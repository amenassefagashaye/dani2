export interface Player {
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
}

export interface Game {
    id: string;
    type: string;
    players: Set<string>;
    calledNumbers: number[];
    gameActive: boolean;
    callInterval: any;
    createdAt: Date;
    lastCalled: Date | null;
    winners: Winner[];
}

export interface Winner {
    playerId: string;
    name: string;
    pattern: string;
    amount: number;
    wonAt: Date;
}

export interface Admin {
    id: string;
    playerId: string;
    permissions: string[];
    lastActive: Date;
}

export interface GameStats {
    totalGames: number;
    activeGames: number;
    totalPlayers: number;
    totalRevenue: number;
    totalWon: number;
}

export interface Message {
    type: string;
    [key: string]: any;
}