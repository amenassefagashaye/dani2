import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { GameManager } from "./game-manager.ts";

// Initialize game manager
const gameManager = new GameManager();

// Track WebSocket connections
const connections = new Map<string, WebSocket>();

interface WebSocketMessage {
    type: string;
    [key: string]: any;
}

function handleWebSocketMessage(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    try {
        switch (data.type) {
            case 'connect':
                handleConnect(ws, data, playerId);
                break;
            case 'register':
                handleRegister(ws, data, playerId);
                break;
            case 'join_game':
                handleJoinGame(ws, data, playerId);
                break;
            case 'call':
                handleCall(ws, data, playerId);
                break;
            case 'mark':
                handleMark(ws, data, playerId);
                break;
            case 'win':
                handleWin(ws, data, playerId);
                break;
            case 'admin_login':
                handleAdminLogin(ws, data, playerId);
                break;
            case 'admin_command':
                handleAdminCommand(ws, data, playerId);
                break;
            case 'ping':
                ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
                break;
            default:
                console.log('Unknown message type:', data.type);
        }
    } catch (error) {
        console.error('Error handling WebSocket message:', error);
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Internal server error'
        }));
    }
}

function handleConnect(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    
    if (player) {
        // Reconnecting player
        player.connected = true;
        player.lastActive = new Date();
        
        // Send current game state
        const gameState = gameManager.getGameState(player.gameId);
        ws.send(JSON.stringify({
            type: 'game_state',
            ...gameState
        }));
    } else {
        // New connection
        ws.send(JSON.stringify({
            type: 'connected',
            playerId,
            message: 'Connected to Bingo server'
        }));
    }
}

function handleRegister(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const success = gameManager.joinGame(playerId, 'default', {
        name: data.name,
        phone: data.phone,
        stake: data.stake,
        boardType: data.boardType,
        isAdmin: data.isAdmin || false
    });
    
    if (success) {
        ws.send(JSON.stringify({
            type: 'registered',
            playerId,
            gameId: 'default'
        }));
        
        // Notify other players
        broadcastToGame('default', {
            type: 'player_joined',
            playerId,
            name: data.name,
            players: gameManager.getAllPlayers()
        }, playerId);
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Failed to register'
        }));
    }
}

function handleJoinGame(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    if (!player) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Player not registered'
        }));
        return;
    }
    
    const gameState = gameManager.getGameState(player.gameId);
    ws.send(JSON.stringify({
        type: 'game_state',
        ...gameState
    }));
}

function handleCall(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    if (!player || !player.isAdmin) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Unauthorized'
        }));
        return;
    }
    
    const result = gameManager.callNumber(player.gameId, data.number);
    if (result) {
        // Broadcast to all players in the game
        broadcastToGame(player.gameId, {
            type: 'number_called',
            number: result.number,
            display: result.display,
            calledBy: player.name
        });
    }
}

function handleMark(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const success = gameManager.markNumber(playerId, data.number);
    if (success) {
        // Broadcast to other players
        const player = gameManager.getPlayer(playerId);
        if (player) {
            broadcastToGame(player.gameId, {
                type: 'player_marked',
                playerId,
                name: player.name,
                number: data.number,
                marked: data.marked
            }, playerId);
        }
    }
}

function handleWin(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const winCheck = gameManager.checkWin(playerId);
    if (winCheck.won) {
        const winAmount = gameManager.processWin(playerId, winCheck.pattern!);
        
        // Broadcast win to all players
        const player = gameManager.getPlayer(playerId);
        if (player) {
            broadcastToGame(player.gameId, {
                type: 'player_won',
                playerId,
                name: player.name,
                pattern: winCheck.pattern,
                amount: winAmount
            });
        }
        
        ws.send(JSON.stringify({
            type: 'win_confirmed',
            amount: winAmount,
            pattern: winCheck.pattern
        }));
    }
}

function handleAdminLogin(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const isValid = gameManager.validateAdmin(data.password);
    if (isValid) {
        gameManager.addAdmin(playerId);
        
        ws.send(JSON.stringify({
            type: 'admin_authenticated',
            message: 'Admin access granted'
        }));
        
        // Send admin stats
        const stats = gameManager.getStats();
        const players = gameManager.getAllPlayers();
        
        ws.send(JSON.stringify({
            type: 'admin_stats',
            stats,
            players
        }));
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Invalid admin password'
        }));
    }
}

function handleAdminCommand(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    if (!player || !player.isAdmin) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Unauthorized'
        }));
        return;
    }
    
    const game = gameManager.getGame(player.gameId);
    if (!game) return;
    
    switch (data.command) {
        case 'start_game':
            gameManager.startGame(player.gameId);
            broadcastToGame(player.gameId, {
                type: 'game_started',
                startedBy: player.name
            });
            break;
            
        case 'stop_game':
            gameManager.stopGame(player.gameId);
            broadcastToGame(player.gameId, {
                type: 'game_stopped',
                stoppedBy: player.name
            });
            break;
            
        case 'call_number':
            if (data.number) {
                const result = gameManager.callNumber(player.gameId, data.number);
                if (result) {
                    broadcastToGame(player.gameId, {
                        type: 'number_called',
                        number: result.number,
                        display: result.display,
                        calledBy: player.name
                    });
                }
            }
            break;
            
        case 'reset_game':
            gameManager.resetGame(player.gameId);
            broadcastToGame(player.gameId, {
                type: 'game_reset',
                resetBy: player.name
            });
            break;
            
        case 'announcement':
            broadcastToGame(player.gameId, {
                type: 'announcement',
                message: data.message,
                from: player.name
            });
            break;
            
        case 'kick_all':
            // This would disconnect all players
            broadcastToGame(player.gameId, {
                type: 'game_kicked',
                message: 'All players have been kicked by admin'
            });
            break;
    }
}

function broadcastToGame(gameId: string, message: any, excludePlayerId?: string): void {
    const game = gameManager.getGame(gameId);
    if (!game) return;
    
    const messageStr = JSON.stringify(message);
    
    game.players.forEach(playerId => {
        if (playerId !== excludePlayerId) {
            const ws = connections.get(playerId);
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(messageStr);
            }
        }
    });
}

function handleHttpRequest(req: Request): Response {
    const url = new URL(req.url);
    
    // CORS headers
    const headers = new Headers({
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
    });
    
    // Handle preflight requests
    if (req.method === "OPTIONS") {
        return new Response(null, { headers });
    }
    
    // API endpoints
    if (url.pathname === "/api/stats") {
        const stats = gameManager.getStats();
        return new Response(JSON.stringify(stats), {
            headers: { ...headers, "Content-Type": "application/json" }
        });
    }
    
    if (url.pathname === "/api/players") {
        const players = gameManager.getAllPlayers();
        return new Response(JSON.stringify(players), {
            headers: { ...headers, "Content-Type": "application/json" }
        });
    }
    
    if (url.pathname === "/api/game/default") {
        const gameState = gameManager.getGameState('default');
        return new Response(JSON.stringify(gameState), {
            headers: { ...headers, "Content-Type": "application/json" }
        });
    }
    
    // WebSocket endpoint
    if (url.pathname === "/ws") {
        if (req.headers.get("upgrade") === "websocket") {
            const { socket, response } = Deno.upgradeWebSocket(req);
            const playerId = `player_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            
            connections.set(playerId, socket);
            
            socket.onopen = () => {
                console.log(`WebSocket connected: ${playerId}`);
                socket.send(JSON.stringify({
                    type: 'connected',
                    playerId,
                    message: 'Welcome to Assefa Digital Bingo!'
                }));
            };
            
            socket.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    handleWebSocketMessage(socket, data, playerId);
                } catch (error) {
                    console.error('Error parsing WebSocket message:', error);
                    socket.send(JSON.stringify({
                        type: 'error',
                        message: 'Invalid message format'
                    }));
                }
            };
            
            socket.onclose = () => {
                console.log(`WebSocket disconnected: ${playerId}`);
                connections.delete(playerId);
                
                const player = gameManager.getPlayer(playerId);
                if (player) {
                    player.connected = false;
                    
                    // Notify other players
                    broadcastToGame(player.gameId, {
                        type: 'player_left',
                        playerId,
                        name: player.name
                    });
                }
            };
            
            socket.onerror = (error) => {
                console.error(`WebSocket error for ${playerId}:`, error);
            };
            
            return response;
        }
        
        return new Response("WebSocket upgrade required", { status: 426 });
    }
    
    // Serve static files for frontend
    if (url.pathname === "/" || url.pathname === "/index.html") {
        return new Response(
            `<!DOCTYPE html>
            <html>
            <head>
                <title>Assefa Digital Bingo Backend</title>
                <style>
                    body { font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
                    .container { background: #f5f5f5; border-radius: 10px; padding: 30px; margin-top: 50px; }
                    h1 { color: #0d47a1; }
                    .status { background: #28a745; color: white; padding: 10px; border-radius: 5px; display: inline-block; }
                    .endpoint { background: #e9ecef; padding: 15px; border-radius: 5px; margin: 10px 0; }
                    code { background: #333; color: #fff; padding: 2px 5px; border-radius: 3px; }
                </style>
            </head>
            <body>
                <div class="container">
                    <h1>🎯 Assefa Digital Bingo Backend Server</h1>
                    <p class="status">🚀 Server is running</p>
                    
                    <h2>📡 Available Endpoints:</h2>
                    
                    <div class="endpoint">
                        <strong>WebSocket</strong>
                        <p><code>ws://${req.headers.get('host')}/ws</code></p>
                        <p>Real-time game communication</p>
                    </div>
                    
                    <div class="endpoint">
                        <strong>Game Statistics</strong>
                        <p><code>GET /api/stats</code></p>
                        <p>Get game statistics</p>
                    </div>
                    
                    <div class="endpoint">
                        <strong>Players List</strong>
                        <p><code>GET /api/players</code></p>
                        <p>Get all connected players</p>
                    </div>
                    
                    <div class="endpoint">
                        <strong>Game State</strong>
                        <p><code>GET /api/game/default</code></p>
                        <p>Get current game state</p>
                    </div>
                    
                    <h2>🔧 Server Information:</h2>
                    <ul>
                        <li>Total Games: ${gameManager.getStats().totalGames}</li>
                        <li>Active Games: ${gameManager.getStats().activeGames}</li>
                        <li>Total Players: ${gameManager.getStats().totalPlayers}</li>
                        <li>WebSocket Connections: ${connections.size}</li>
                    </ul>
                    
                    <p style="margin-top: 30px; color: #666;">
                        Frontend should be hosted separately (GitHub Pages) and connect to this backend.
                    </p>
                </div>
            </body>
            </html>`,
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
    }
    
    // 404 for unknown routes
    return new Response("Not Found", { status: 404 });
}

// Start server
console.log("🚀 Assefa Digital Bingo Server starting on http://localhost:8080");
serve(handleHttpRequest, { port: 8080 });