import { Player, Game, Admin, GameStats, Message } from './types.ts';

export class GameManager {
    private games: Map<string, Game> = new Map();
    private players: Map<string, Player> = new Map();
    private admins: Map<string, Admin> = new Map();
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
            winners: []
        };
        
        this.games.set(gameId, game);
        this.gameStats.totalGames++;
        this.gameStats.activeGames++;
        
        return game;
    }
    
    joinGame(playerId: string, gameId: string, playerData: Partial<Player>): boolean {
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
        if (!game || !game.gameActive) return null;
        
        // Check if number already called
        if (game.calledNumbers.includes(number)) {
            return null;
        }
        
        game.calledNumbers.push(number);
        game.lastCalled = new Date();
        
        let display = number.toString();
        if (game.type === '75ball' || game.type === '50ball' || game.type === 'pattern') {
            const letters = 'BINGO';
            let columnSize = game.type === '75ball' || game.type === 'pattern' ? 15 : 10;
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
        
        // Simplified win check - in real implementation, check bingo patterns
        const marksCount = player.marks.size;
        const totalNumbers = game.type === '75ball' ? 24 : 
                            game.type === '90ball' ? 15 :
                            game.type === '30ball' ? 9 :
                            game.type === '50ball' ? 24 :
                            game.type === 'pattern' ? 24 : 45;
        
        // For now, win if marked all numbers
        if (marksCount >= totalNumbers * 0.8) {
            return { won: true, pattern: 'full-house' };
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
                isAdmin: player.isAdmin
            } : null;
        }).filter(p => p !== null);
        
        return {
            gameId,
            type: game.type,
            gameActive: game.gameActive,
            calledNumbers: game.calledNumbers,
            players,
            winners: game.winners.slice(-10)
        };
    }
    
    getPlayer(playerId: string): Player | undefined {
        return this.players.get(playerId);
    }
    
    getGame(gameId: string): Game | undefined {
        return this.games.get(gameId);
    }
    
    getAllPlayers(): Player[] {
        return Array.from(this.players.values());
    }
    
    getStats(): GameStats {
        return this.gameStats;
    }
    
    startGame(gameId: string): boolean {
        const game = this.games.get(gameId);
        if (!game) return false;
        
        game.gameActive = true;
        game.calledNumbers = [];
        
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
    
    broadcastToGame(gameId: string, message: Message, excludePlayerId?: string): void {
        // This would be implemented with WebSocket connections
        // For now, it's a placeholder
        console.log(`Broadcast to game ${gameId}:`, message);
    }
    
    cleanupInactivePlayers(timeoutMs: number = 300000): void { // 5 minutes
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