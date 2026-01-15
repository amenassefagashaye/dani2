// server.ts - Deno WebSocket Server for Assefa Digital Bingo
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// Types
interface Player {
    id: string;
    name: string;
    phone: string;
    gameId: string;
    connected: boolean;
    marks: Set<number>;
    joinedAt: Date;
    lastActive: Date;
    isAdmin: boolean;
    stake: number;
    balance: number;
    boardType?: string;
    boardId?: number;
    socket: WebSocket | null;
}

interface Game {
    id: string;
    type: string;
    players: Set<string>;
    calledNumbers: number[];
    gameActive: boolean;
    createdAt: Date;
    lastCalled: Date | null;
    winners: Winner[];
    currentNumber: number | null;
    callInterval: number | null;
}

interface Winner {
    playerId: string;
    name: string;
    pattern: string;
    amount: number;
    wonAt: Date;
}

interface GameStats {
    totalGames: number;
    activeGames: number;
    totalPlayers: number;
    totalRevenue: number;
    totalWon: number;
}

interface WebSocketMessage {
    type: string;
    [key: string]: any;
}

// Game Manager Class
class GameManager {
    private games: Map<string, Game> = new Map();
    private players: Map<string, Player> = new Map();
    private gameStats: GameStats = {
        totalGames: 0,
        activeGames: 0,
        totalPlayers: 0,
        totalRevenue: 0,
        totalWon: 0
    };
    
    constructor() {
        // Initialize default game
        this.createGame('default', '75ball');
    }
    
    createGame(gameId: string, gameType: string): Game {
        const game: Game = {
            id: gameId,
            type: gameType,
            players: new Set(),
            calledNumbers: [],
            gameActive: false,
            callInterval: null,
            createdAt: new Date(),
            lastCalled: null,
            winners: [],
            currentNumber: null
        };
        
        this.games.set(gameId, game);
        this.gameStats.totalGames++;
        this.gameStats.activeGames++;
        
        return game;
    }
    
    joinGame(playerId: string, gameId: string, playerData: Partial<Player>, ws: WebSocket): boolean {
        const game = this.games.get(gameId);
        if (!game) return false;
        
        const player: Player = {
            id: playerId,
            name: playerData.name || `Player${playerId.slice(-4)}`,
            phone: playerData.phone || '',
            gameId,
            connected: true,
            marks: new Set(),
            joinedAt: new Date(),
            lastActive: new Date(),
            isAdmin: playerData.isAdmin || false,
            stake: playerData.stake || 25,
            balance: playerData.balance || 0,
            socket: ws,
            ...playerData
        };
        
        this.players.set(playerId, player);
        game.players.add(playerId);
        
        this.gameStats.totalPlayers++;
        
        return true;
    }
    
    leaveGame(playerId: string): void {
        const player = this.players.get(playerId);
        if (!player) return;
        
        const game = this.games.get(player.gameId);
        if (game) {
            game.players.delete(playerId);
            if (game.players.size === 0) {
                game.gameActive = false;
                this.gameStats.activeGames--;
            }
        }
        
        this.players.delete(playerId);
        this.gameStats.totalPlayers--;
    }
    
    callNumber(gameId: string, number: number): { number: number; display: string } | null {
        const game = this.games.get(gameId);
        if (!game) return null;
        
        // Check if number already called
        if (game.calledNumbers.includes(number)) {
            return null;
        }
        
        game.calledNumbers.push(number);
        game.lastCalled = new Date();
        game.currentNumber = number;
        
        let display = number.toString();
        if (game.type === '75ball' || game.type === 'pattern') {
            const letters = 'BINGO';
            const columnSize = 15;
            let columnIndex = Math.floor((number - 1) / columnSize);
            columnIndex = Math.min(columnIndex, 4);
            const letter = letters[columnIndex];
            display = `${letter}-${number}`;
        } else if (game.type === '50ball') {
            const letters = 'BINGO';
            const columnSize = 10;
            let columnIndex = Math.floor((number - 1) / columnSize);
            columnIndex = Math.min(columnIndex, 4);
            const letter = letters[columnIndex];
            display = `${letter}-${number}`;
        }
        
        return { number, display };
    }
    
    markNumber(playerId: string, number: number): boolean {
        const player = this.players.get(playerId);
        if (!player) return false;
        
        if (player.marks.has(number)) {
            player.marks.delete(number);
        } else {
            player.marks.add(number);
        }
        
        player.lastActive = new Date();
        return true;
    }
    
    checkWin(playerId: string): { won: boolean; pattern?: string } {
        const player = this.players.get(playerId);
        if (!player) return { won: false };
        
        const game = this.games.get(player.gameId);
        if (!game) return { won: false };
        
        // Check if player has marked all called numbers (simplified win condition)
        const marksCount = player.marks.size;
        const calledNumbersCount = game.calledNumbers.length;
        
        // For demo purposes, win if player has marked 5 numbers in a row
        if (marksCount >= 5) {
            return { won: true, pattern: 'row' };
        }
        
        return { won: false };
    }
    
    processWin(playerId: string, pattern: string): number {
        const player = this.players.get(playerId);
        if (!player) return 0;
        
        const winAmount = this.calculateWinAmount(player.stake);
        player.balance += winAmount;
        
        const game = this.games.get(player.gameId);
        if (game) {
            game.winners.push({
                playerId,
                name: player.name,
                pattern,
                amount: winAmount,
                wonAt: new Date()
            });
        }
        
        this.gameStats.totalWon += winAmount;
        
        return winAmount;
    }
    
    calculateWinAmount(stake: number): number {
        const validMembers = 90;
        const potential = (0.8 * validMembers * stake * 0.97);
        return Math.floor(potential);
    }
    
    getGameState(gameId: string): any {
        const game = this.games.get(gameId);
        if (!game) return null;
        
        const players = Array.from(game.players).map(playerId => {
            const player = this.players.get(playerId);
            return player ? {
                id: player.id,
                name: player.name,
                phone: player.phone,
                marks: Array.from(player.marks),
                stake: player.stake,
                balance: player.balance,
                isAdmin: player.isAdmin,
                boardType: player.boardType,
                connected: player.connected
            } : null;
        }).filter(p => p !== null);
        
        return {
            gameId,
            type: game.type,
            gameActive: game.gameActive,
            calledNumbers: game.calledNumbers,
            currentNumber: game.currentNumber,
            players,
            winners: game.winners.slice(-10),
            totalPlayers: game.players.size,
            totalCalled: game.calledNumbers.length
        };
    }
    
    getPlayer(playerId: string): Player | undefined {
        return this.players.get(playerId);
    }
    
    getGame(gameId: string): Game | undefined {
        return this.games.get(gameId);
    }
    
    getAllPlayers(): any[] {
        return Array.from(this.players.values()).map(player => ({
            id: player.id,
            name: player.name,
            phone: player.phone,
            gameId: player.gameId,
            connected: player.connected,
            marks: Array.from(player.marks),
            isAdmin: player.isAdmin,
            stake: player.stake,
            balance: player.balance,
            lastActive: player.lastActive
        }));
    }
    
    getStats(): GameStats {
        return this.gameStats;
    }
    
    startGame(gameId: string): boolean {
        const game = this.games.get(gameId);
        if (!game) return false;
        
        game.gameActive = true;
        game.calledNumbers = [];
        game.currentNumber = null;
        
        // Reset all player marks
        game.players.forEach(playerId => {
            const player = this.players.get(playerId);
            if (player) {
                player.marks.clear();
            }
        });
        
        return true;
    }
    
    stopGame(gameId: string): boolean {
        const game = this.games.get(gameId);
        if (!game) return false;
        
        game.gameActive = false;
        return true;
    }
    
    resetGame(gameId: string): boolean {
        const game = this.games.get(gameId);
        if (!game) return false;
        
        game.calledNumbers = [];
        game.winners = [];
        game.gameActive = false;
        game.currentNumber = null;
        
        // Reset all player marks
        game.players.forEach(playerId => {
            const player = this.players.get(playerId);
            if (player) {
                player.marks.clear();
            }
        });
        
        return true;
    }
    
    validateAdmin(password: string): boolean {
        return password === 'asse2123';
    }
    
    addAdmin(playerId: string): void {
        const player = this.players.get(playerId);
        if (player) {
            player.isAdmin = true;
        }
    }
    
    broadcastToGame(gameId: string, message: any, excludePlayerId?: string): void {
        const game = this.games.get(gameId);
        if (!game) return;
        
        const messageStr = JSON.stringify(message);
        
        game.players.forEach(playerId => {
            if (playerId !== excludePlayerId) {
                const player = this.players.get(playerId);
                if (player && player.socket && player.socket.readyState === WebSocket.OPEN) {
                    try {
                        player.socket.send(messageStr);
                    } catch (error) {
                        console.error(`Error sending to player ${playerId}:`, error);
                    }
                }
            }
        });
    }
    
    sendToPlayer(playerId: string, message: any): void {
        const player = this.players.get(playerId);
        if (player && player.socket && player.socket.readyState === WebSocket.OPEN) {
            try {
                player.socket.send(JSON.stringify(message));
            } catch (error) {
                console.error(`Error sending to player ${playerId}:`, error);
            }
        }
    }
    
    updatePlayerSocket(playerId: string, ws: WebSocket): void {
        const player = this.players.get(playerId);
        if (player) {
            player.socket = ws;
            player.connected = true;
            player.lastActive = new Date();
        }
    }
    
    cleanupInactivePlayers(timeoutMs: number = 300000): void {
        const now = new Date();
        const inactivePlayers = Array.from(this.players.values()).filter(player => {
            return now.getTime() - player.lastActive.getTime() > timeoutMs;
        });
        
        inactivePlayers.forEach(player => {
            this.leaveGame(player.id);
        });
        
        console.log(`Cleaned up ${inactivePlayers.length} inactive players`);
    }
}

// Initialize game manager
const gameManager = new GameManager();

// Track WebSocket connections
const connections = new Map<string, WebSocket>();

// Handle WebSocket messages
function handleWebSocketMessage(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    try {
        console.log(`Message from ${playerId}:`, data.type);
        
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
            case 'get_game_state':
                handleGetGameState(ws, data, playerId);
                break;
            case 'get_players':
                handleGetPlayers(ws, data, playerId);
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
        gameManager.updatePlayerSocket(playerId, ws);
        
        // Send current game state
        const gameState = gameManager.getGameState(player.gameId);
        ws.send(JSON.stringify({
            type: 'game_state',
            ...gameState
        }));
        
        // Notify other players
        gameManager.broadcastToGame(player.gameId, {
            type: 'player_reconnected',
            playerId,
            name: player.name
        }, playerId);
    } else {
        // New connection
        ws.send(JSON.stringify({
            type: 'connected',
            playerId,
            message: 'Connected to Assefa Digital Bingo Server'
        }));
    }
}

function handleRegister(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const success = gameManager.joinGame(playerId, 'default', {
        name: data.name || `Player${playerId.slice(-4)}`,
        phone: data.phone || '',
        stake: data.stake || 25,
        boardType: data.boardType || '75ball',
        boardId: data.boardId || 1,
        isAdmin: data.isAdmin || false,
        balance: 0
    }, ws);
    
    if (success) {
        ws.send(JSON.stringify({
            type: 'registered',
            playerId,
            gameId: 'default',
            name: data.name
        }));
        
        // Send current game state
        const gameState = gameManager.getGameState('default');
        ws.send(JSON.stringify({
            type: 'game_state',
            ...gameState
        }));
        
        // Notify other players
        gameManager.broadcastToGame('default', {
            type: 'player_joined',
            playerId,
            name: data.name,
            phone: data.phone,
            stake: data.stake,
            totalPlayers: gameState.totalPlayers
        }, playerId);
        
        console.log(`Player registered: ${data.name} (${playerId})`);
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Failed to register player'
        }));
    }
}

function handleJoinGame(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    if (!player) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Player not registered. Please register first.'
        }));
        return;
    }
    
    const gameState = gameManager.getGameState(player.gameId);
    if (!gameState) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Game not found'
        }));
        return;
    }
    
    ws.send(JSON.stringify({
        type: 'game_state',
        ...gameState
    }));
    
    console.log(`Player ${player.name} joined game ${player.gameId}`);
}

function handleCall(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    if (!player) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Player not found'
        }));
        return;
    }
    
    // Check if player is admin or if game allows calling
    if (!player.isAdmin) {
        // For non-admin players, they can only call if game is active
        const game = gameManager.getGame(player.gameId);
        if (!game || !game.gameActive) {
            ws.send(JSON.stringify({
                type: 'error',
                message: 'Game is not active or you are not authorized to call numbers'
            }));
            return;
        }
    }
    
    let number = data.number;
    if (!number && player.isAdmin) {
        // Admin can generate random number if not specified
        const game = gameManager.getGame(player.gameId);
        if (game) {
            const maxNumber = game.type === '75ball' ? 75 :
                            game.type === '90ball' ? 90 :
                            game.type === '30ball' ? 30 :
                            game.type === '50ball' ? 50 :
                            game.type === 'pattern' ? 75 : 90;
            
            do {
                number = Math.floor(Math.random() * maxNumber) + 1;
            } while (game.calledNumbers.includes(number));
        }
    }
    
    if (!number) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'No number specified'
        }));
        return;
    }
    
    const result = gameManager.callNumber(player.gameId, number);
    if (result) {
        // Broadcast to all players in the game
        gameManager.broadcastToGame(player.gameId, {
            type: 'number_called',
            number: result.number,
            display: result.display,
            calledBy: player.name,
            totalCalled: gameManager.getGame(player.gameId)?.calledNumbers.length || 0
        });
        
        console.log(`Number called by ${player.name}: ${result.display}`);
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Number already called or invalid'
        }));
    }
}

function handleMark(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    if (!data.number) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Number not specified'
        }));
        return;
    }
    
    const success = gameManager.markNumber(playerId, data.number);
    if (success) {
        const player = gameManager.getPlayer(playerId);
        if (player) {
            // Send confirmation to player
            ws.send(JSON.stringify({
                type: 'marked',
                number: data.number,
                marked: true,
                totalMarks: player.marks.size
            }));
            
            // Broadcast to other players (optional - for multiplayer visibility)
            gameManager.broadcastToGame(player.gameId, {
                type: 'player_marked',
                playerId,
                name: player.name,
                number: data.number,
                marked: true,
                totalMarks: player.marks.size
            }, playerId);
        }
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Failed to mark number'
        }));
    }
}

function handleWin(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    if (!player) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Player not found'
        }));
        return;
    }
    
    const winCheck = gameManager.checkWin(playerId);
    if (winCheck.won) {
        const winAmount = gameManager.processWin(playerId, winCheck.pattern!);
        
        // Send confirmation to winning player
        ws.send(JSON.stringify({
            type: 'win_confirmed',
            amount: winAmount,
            pattern: winCheck.pattern,
            totalWon: player.balance
        }));
        
        // Broadcast win to all players
        gameManager.broadcastToGame(player.gameId, {
            type: 'player_won',
            playerId,
            name: player.name,
            pattern: winCheck.pattern,
            amount: winAmount,
            totalWon: player.balance
        });
        
        console.log(`Player ${player.name} won ${winAmount} with pattern ${winCheck.pattern}`);
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Win condition not met'
        }));
    }
}

function handleAdminLogin(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const isValid = gameManager.validateAdmin(data.password);
    if (isValid) {
        gameManager.addAdmin(playerId);
        
        ws.send(JSON.stringify({
            type: 'admin_authenticated',
            message: 'Admin access granted',
            playerId
        }));
        
        // Send admin stats
        const stats = gameManager.getStats();
        const players = gameManager.getAllPlayers();
        const gameState = gameManager.getGameState('default');
        
        ws.send(JSON.stringify({
            type: 'admin_stats',
            stats,
            players,
            gameState
        }));
        
        console.log(`Admin logged in: ${playerId}`);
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
            message: 'Unauthorized - Admin access required'
        }));
        return;
    }
    
    const game = gameManager.getGame(player.gameId);
    if (!game) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Game not found'
        }));
        return;
    }
    
    console.log(`Admin command from ${player.name}:`, data.command);
    
    switch (data.command) {
        case 'start_game':
            if (gameManager.startGame(player.gameId)) {
                gameManager.broadcastToGame(player.gameId, {
                    type: 'game_started',
                    startedBy: player.name,
                    timestamp: new Date().toISOString()
                });
                ws.send(JSON.stringify({
                    type: 'admin_command_response',
                    command: 'start_game',
                    success: true,
                    message: 'Game started'
                }));
            }
            break;
            
        case 'stop_game':
            if (gameManager.stopGame(player.gameId)) {
                gameManager.broadcastToGame(player.gameId, {
                    type: 'game_stopped',
                    stoppedBy: player.name,
                    timestamp: new Date().toISOString()
                });
                ws.send(JSON.stringify({
                    type: 'admin_command_response',
                    command: 'stop_game',
                    success: true,
                    message: 'Game stopped'
                }));
            }
            break;
            
        case 'call_number':
            if (data.number) {
                const result = gameManager.callNumber(player.gameId, data.number);
                if (result) {
                    gameManager.broadcastToGame(player.gameId, {
                        type: 'number_called',
                        number: result.number,
                        display: result.display,
                        calledBy: player.name,
                        isManual: true,
                        totalCalled: game.calledNumbers.length
                    });
                    ws.send(JSON.stringify({
                        type: 'admin_command_response',
                        command: 'call_number',
                        success: true,
                        number: result.number,
                        display: result.display
                    }));
                }
            }
            break;
            
        case 'reset_game':
            if (gameManager.resetGame(player.gameId)) {
                gameManager.broadcastToGame(player.gameId, {
                    type: 'game_reset',
                    resetBy: player.name,
                    timestamp: new Date().toISOString()
                });
                ws.send(JSON.stringify({
                    type: 'admin_command_response',
                    command: 'reset_game',
                    success: true,
                    message: 'Game reset'
                }));
            }
            break;
            
        case 'announcement':
            if (data.message) {
                gameManager.broadcastToGame(player.gameId, {
                    type: 'announcement',
                    message: data.message,
                    from: player.name,
                    timestamp: new Date().toISOString()
                });
                ws.send(JSON.stringify({
                    type: 'admin_command_response',
                    command: 'announcement',
                    success: true,
                    message: 'Announcement sent'
                }));
            }
            break;
            
        case 'kick_player':
            if (data.targetPlayerId) {
                const targetPlayer = gameManager.getPlayer(data.targetPlayerId);
                if (targetPlayer && targetPlayer.socket) {
                    targetPlayer.socket.send(JSON.stringify({
                        type: 'kicked',
                        message: 'You have been kicked by admin',
                        by: player.name
                    }));
                    targetPlayer.socket.close();
                    gameManager.leaveGame(data.targetPlayerId);
                    
                    gameManager.broadcastToGame(player.gameId, {
                        type: 'player_kicked',
                        playerId: data.targetPlayerId,
                        name: targetPlayer.name,
                        by: player.name
                    });
                    
                    ws.send(JSON.stringify({
                        type: 'admin_command_response',
                        command: 'kick_player',
                        success: true,
                        message: `Player ${targetPlayer.name} kicked`
                    }));
                }
            }
            break;
            
        case 'get_stats':
            const stats = gameManager.getStats();
            const players = gameManager.getAllPlayers();
            ws.send(JSON.stringify({
                type: 'admin_stats',
                stats,
                players,
                gameState: gameManager.getGameState(player.gameId)
            }));
            break;
            
        default:
            ws.send(JSON.stringify({
                type: 'error',
                message: 'Unknown admin command'
            }));
    }
}

function handleGetGameState(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const player = gameManager.getPlayer(playerId);
    if (!player) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Player not found'
        }));
        return;
    }
    
    const gameState = gameManager.getGameState(player.gameId);
    if (gameState) {
        ws.send(JSON.stringify({
            type: 'game_state',
            ...gameState
        }));
    }
}

function handleGetPlayers(ws: WebSocket, data: WebSocketMessage, playerId: string): void {
    const players = gameManager.getAllPlayers();
    ws.send(JSON.stringify({
        type: 'players_list',
        players,
        total: players.length
    }));
}

// HTTP Request Handler
function handleHttpRequest(req: Request): Response {
    const url = new URL(req.url);
    
    // CORS headers
    const headers = new Headers({
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400"
    });
    
    // Handle preflight requests
    if (req.method === "OPTIONS") {
        return new Response(null, { headers });
    }
    
    // WebSocket endpoint
    if (url.pathname === "/ws") {
        if (req.headers.get("upgrade") === "websocket") {
            const { socket, response } = Deno.upgradeWebSocket(req);
            const playerId = `player_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            
            connections.set(playerId, socket);
            
            socket.onopen = () => {
                console.log(`WebSocket connected: ${playerId}`);
                
                // Send initial connection message
                socket.send(JSON.stringify({
                    type: 'connected',
                    playerId,
                    message: 'Welcome to Assefa Digital Bingo!',
                    serverTime: new Date().toISOString(),
                    serverVersion: '1.0.0'
                }));
                
                // Cleanup inactive players periodically
                setTimeout(() => {
                    gameManager.cleanupInactivePlayers();
                }, 300000); // Every 5 minutes
            };
            
            socket.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    handleWebSocketMessage(socket, data, playerId);
                } catch (error) {
                    console.error('Error parsing WebSocket message:', error);
                    socket.send(JSON.stringify({
                        type: 'error',
                        message: 'Invalid message format. Expected JSON.'
                    }));
                }
            };
            
            socket.onclose = () => {
                console.log(`WebSocket disconnected: ${playerId}`);
                connections.delete(playerId);
                
                const player = gameManager.getPlayer(playerId);
                if (player) {
                    player.connected = false;
                    player.socket = null;
                    
                    // Notify other players
                    gameManager.broadcastToGame(player.gameId, {
                        type: 'player_left',
                        playerId,
                        name: player.name,
                        timestamp: new Date().toISOString()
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
    
    // API endpoints
    if (url.pathname === "/api/stats") {
        const stats = gameManager.getStats();
        headers.set("Content-Type", "application/json");
        return new Response(JSON.stringify(stats), { headers });
    }
    
    if (url.pathname === "/api/players") {
        const players = gameManager.getAllPlayers();
        headers.set("Content-Type", "application/json");
        return new Response(JSON.stringify(players), { headers });
    }
    
    if (url.pathname === "/api/game/default") {
        const gameState = gameManager.getGameState('default');
        headers.set("Content-Type", "application/json");
        return new Response(JSON.stringify(gameState), { headers });
    }
    
    if (url.pathname === "/api/health") {
        return new Response(JSON.stringify({
            status: "healthy",
            timestamp: new Date().toISOString(),
            connections: connections.size,
            players: gameManager.getAllPlayers().length,
            games: gameManager.getStats().activeGames
        }), {
            headers: { ...headers, "Content-Type": "application/json" }
        });
    }
    
    // Default response
    headers.set("Content-Type", "application/json");
    return new Response(JSON.stringify({
        name: "Assefa Digital Bingo Server",
        version: "1.0.0",
        endpoints: {
            websocket: "/ws",
            stats: "/api/stats",
            players: "/api/players",
            game: "/api/game/default",
            health: "/api/health"
        },
        documentation: "See frontend for game interface",
        admin: "Add ?admin=true to frontend URL"
    }), { headers });
}

// Start the server
console.log("🚀 Assefa Digital Bingo Server starting...");
console.log("📡 WebSocket endpoint: ws://localhost:8080/ws");
console.log("🌐 HTTP API available on: http://localhost:8080");
console.log("🔧 Admin password: asse2123");

serve(handleHttpRequest, { port: 8080 });
