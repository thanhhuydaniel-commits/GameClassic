export const BOARD_SIZE = 8;

export const COLORS = {
  WHITE: 'w',
  BLACK: 'b',
};

export const PIECE_TYPES = {
  PAWN: 'p',
  KNIGHT: 'n',
  BISHOP: 'b',
  ROOK: 'r',
  QUEEN: 'q',
  KING: 'k',
};

export const PROMOTION_PIECES = ['q', 'r', 'b', 'n'];

const FILES = 'abcdefgh';
const BACK_RANK = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

const KING_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

export function coordToAlgebraic(r, c) {
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) {
    return '';
  }
  return `${FILES[c]}${8 - r}`;
}

export function algebraicToCoord(sq) {
  if (typeof sq !== 'string' || sq.length !== 2) return null;
  const c = FILES.indexOf(sq[0].toLowerCase());
  const rank = Number(sq[1]);
  if (c < 0 || !Number.isInteger(rank) || rank < 1 || rank > 8) return null;
  return { r: 8 - rank, c };
}

function opponentOf(color) {
  return color === 'w' ? 'b' : 'w';
}

function isInside(r, c) {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

function clonePiece(piece) {
  return piece ? { color: piece.color, type: piece.type } : null;
}

/**
 * ChessModel — Full FIDE Chess rules engine (pure JS, zero external dependencies).
 * Coordinate system: r = 0..7 (0 = rank 8 / Black, 7 = rank 1 / White), c = 0..7 (0 = file a, 7 = file h).
 */
export class ChessModel {
  constructor() {
    this.reset();
  }

  reset() {
    this.board = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));

    for (let c = 0; c < BOARD_SIZE; c += 1) {
      this.board[0][c] = { color: 'b', type: BACK_RANK[c] };
      this.board[1][c] = { color: 'b', type: 'p' };
      this.board[6][c] = { color: 'w', type: 'p' };
      this.board[7][c] = { color: 'w', type: BACK_RANK[c] };
    }

    this.turn = 'w';
    this.castling = { wK: true, wQ: true, bK: true, bQ: true };
    this.enPassantTarget = null; // { r, c } | null
    this.halfmoveClock = 0;
    this.fullmoveNumber = 1;
    this.status = 'playing'; // 'playing' | 'checkmate' | 'stalemate' | 'draw'
    this.winner = null; // 'w' | 'b' | 'DRAW' | null
    this.endReason = null; // null | 'checkmate' | 'stalemate' | 'threefold' | 'insufficient' | 'fifty-move'
    this.captured = { w: [], b: [] };
    this.moveHistory = [];
    this._undoStack = [];
    this._positionCounts = new Map();

    const startKey = this._getPositionKey();
    this._positionCounts.set(startKey, 1);

    return this.getState();
  }

  /**
   * Load a standard FEN string (useful for testing FIDE edge cases).
   */
  loadFen(fen) {
    const parts = String(fen || '').trim().split(/\s+/);
    if (parts.length < 4) {
      throw new Error('Invalid FEN string');
    }

    const [placement, activeColor, castlingStr, epStr, halfStr = '0', fullStr = '1'] = parts;
    const rows = placement.split('/');
    if (rows.length !== 8) {
      throw new Error('Invalid FEN board rows');
    }

    this.board = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));
    for (let r = 0; r < 8; r += 1) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          c += Number(ch);
        } else {
          const isWhite = ch === ch.toUpperCase();
          const type = ch.toLowerCase();
          if (!'pnbrqk'.includes(type) || c >= 8) {
            throw new Error(`Invalid FEN piece: ${ch}`);
          }
          this.board[r][c] = { color: isWhite ? 'w' : 'b', type };
          c += 1;
        }
      }
      if (c !== 8) {
        throw new Error(`Invalid FEN row width at row ${r}`);
      }
    }

    this.turn = activeColor === 'b' ? 'b' : 'w';
    this.castling = {
      wK: castlingStr.includes('K'),
      wQ: castlingStr.includes('Q'),
      bK: castlingStr.includes('k'),
      bQ: castlingStr.includes('q'),
    };
    this.enPassantTarget = epStr && epStr !== '-' ? algebraicToCoord(epStr) : null;
    this.halfmoveClock = Math.max(0, Number.parseInt(halfStr, 10) || 0);
    this.fullmoveNumber = Math.max(1, Number.parseInt(fullStr, 10) || 1);
    this.captured = { w: [], b: [] };
    this.moveHistory = [];
    this._undoStack = [];
    this._positionCounts = new Map();

    const key = this._getPositionKey();
    this._positionCounts.set(key, 1);

    this._evaluateGameStatus();
    return this.getState();
  }

  clone() {
    const copy = new ChessModel();
    copy.board = this.board.map((row) => row.map((cell) => clonePiece(cell)));
    copy.turn = this.turn;
    copy.castling = { ...this.castling };
    copy.enPassantTarget = this.enPassantTarget ? { ...this.enPassantTarget } : null;
    copy.halfmoveClock = this.halfmoveClock;
    copy.fullmoveNumber = this.fullmoveNumber;
    copy.status = this.status;
    copy.winner = this.winner;
    copy.endReason = this.endReason;
    copy.captured = {
      w: this.captured.w.slice(),
      b: this.captured.b.slice(),
    };
    copy.moveHistory = this.moveHistory.map((m) => ({
      ...m,
      from: { ...m.from },
      to: { ...m.to },
    }));
    copy._undoStack = this._undoStack.map((snap) => ({
      ...snap,
      from: { ...snap.from },
      to: { ...snap.to },
      movedPiece: clonePiece(snap.movedPiece),
      capturedPiece: clonePiece(snap.capturedPiece),
      capturedPos: snap.capturedPos ? { ...snap.capturedPos } : null,
      prevCastling: { ...snap.prevCastling },
      prevEnPassantTarget: snap.prevEnPassantTarget ? { ...snap.prevEnPassantTarget } : null,
    }));
    copy._positionCounts = new Map(this._positionCounts);
    return copy;
  }

  getBoard() {
    return this.board.map((row) => row.map((cell) => clonePiece(cell)));
  }

  getPiece(r, c) {
    if (!isInside(r, c)) return null;
    return clonePiece(this.board[r][c]);
  }

  getKingPos(color) {
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const piece = this.board[r][c];
        if (piece && piece.color === color && piece.type === 'k') {
          return { r, c };
        }
      }
    }
    return null;
  }

  isSquareAttacked(r, c, byColor) {
    // Pawn attacks
    const pawnSourceRow = byColor === 'w' ? r + 1 : r - 1;
    if (pawnSourceRow >= 0 && pawnSourceRow < BOARD_SIZE) {
      for (const dc of [-1, 1]) {
        const pc = c + dc;
        if (pc >= 0 && pc < BOARD_SIZE) {
          const p = this.board[pawnSourceRow][pc];
          if (p && p.color === byColor && p.type === 'p') {
            return true;
          }
        }
      }
    }

    // Knight attacks
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
        const p = this.board[nr][nc];
        if (p && p.color === byColor && p.type === 'n') {
          return true;
        }
      }
    }

    // King attacks
    for (const [dr, dc] of KING_OFFSETS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
        const p = this.board[nr][nc];
        if (p && p.color === byColor && p.type === 'k') {
          return true;
        }
      }
    }

    // Diagonal rays (Bishop / Queen)
    for (const [dr, dc] of BISHOP_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
        const p = this.board[nr][nc];
        if (p) {
          if (p.color === byColor && (p.type === 'b' || p.type === 'q')) {
            return true;
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // Orthogonal rays (Rook / Queen)
    for (const [dr, dc] of ROOK_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
        const p = this.board[nr][nc];
        if (p) {
          if (p.color === byColor && (p.type === 'r' || p.type === 'q')) {
            return true;
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    return false;
  }

  isInCheck(color = this.turn) {
    const kingPos = this.getKingPos(color);
    if (!kingPos) return false;
    return this.isSquareAttacked(kingPos.r, kingPos.c, opponentOf(color));
  }

  getLegalMoves(r, c) {
    if (this.status !== 'playing') return [];
    if (!isInside(r, c)) return [];
    const piece = this.board[r][c];
    if (!piece || piece.color !== this.turn) return [];
    return this._generateLegalMovesForPiece(r, c, piece);
  }

  getAllLegalMoves(color = this.turn) {
    if (this.status !== 'playing' && color === this.turn) {
      return [];
    }
    return this._generateAllLegalMovesForColor(color);
  }

  _generateAllLegalMovesForColor(color) {
    const moves = [];
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const piece = this.board[r][c];
        if (piece && piece.color === color) {
          const pieceMoves = this._generateLegalMovesForPiece(r, c, piece);
          for (let i = 0; i < pieceMoves.length; i += 1) {
            moves.push(pieceMoves[i]);
          }
        }
      }
    }
    return moves;
  }

  _generateLegalMovesForPiece(r, c, piece) {
    const pseudo = this._generatePseudoLegalMoves(r, c, piece);
    const legal = [];
    for (let i = 0; i < pseudo.length; i += 1) {
      if (this._isMoveSafeForKing(pseudo[i], piece.color)) {
        legal.push(pseudo[i]);
      }
    }
    return legal;
  }

  _generatePseudoLegalMoves(r, c, piece) {
    const moves = [];
    const { color, type } = piece;
    const enemy = opponentOf(color);

    const pushMove = (toR, toC, opts = {}) => {
      const target = this.board[toR][toC];
      const captured = opts.captured !== undefined ? opts.captured : clonePiece(target);
      moves.push({
        from: { r, c },
        to: { r: toR, c: toC },
        piece: { color, type },
        captured,
        isCapture: Boolean(captured),
        isCastle: opts.isCastle || null,
        isEnPassant: Boolean(opts.isEnPassant),
        requiresPromotion: Boolean(opts.requiresPromotion),
      });
    };

    if (type === 'p') {
      const dir = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      const promoRow = color === 'w' ? 0 : 7;

      const oneR = r + dir;
      if (isInside(oneR, c) && !this.board[oneR][c]) {
        pushMove(oneR, c, { requiresPromotion: oneR === promoRow });
        const twoR = r + dir * 2;
        if (r === startRow && isInside(twoR, c) && !this.board[twoR][c]) {
          pushMove(twoR, c);
        }
      }

      for (const dc of [-1, 1]) {
        const nc = c + dc;
        if (!isInside(oneR, nc)) continue;
        const target = this.board[oneR][nc];
        if (target && target.color === enemy) {
          pushMove(oneR, nc, { requiresPromotion: oneR === promoRow });
        } else if (
          this.enPassantTarget &&
          this.enPassantTarget.r === oneR &&
          this.enPassantTarget.c === nc
        ) {
          const epVictim = this.board[r][nc];
          if (epVictim && epVictim.color === enemy && epVictim.type === 'p') {
            pushMove(oneR, nc, {
              captured: clonePiece(epVictim),
              isEnPassant: true,
            });
          }
        }
      }
      return moves;
    }

    if (type === 'n') {
      for (const [dr, dc] of KNIGHT_OFFSETS) {
        const nr = r + dr;
        const nc = c + dc;
        if (!isInside(nr, nc)) continue;
        const target = this.board[nr][nc];
        if (!target || target.color === enemy) {
          pushMove(nr, nc);
        }
      }
      return moves;
    }

    if (type === 'b' || type === 'r' || type === 'q') {
      const dirs = type === 'b' ? BISHOP_DIRS : type === 'r' ? ROOK_DIRS : QUEEN_DIRS;
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (isInside(nr, nc)) {
          const target = this.board[nr][nc];
          if (!target) {
            pushMove(nr, nc);
          } else {
            if (target.color === enemy) {
              pushMove(nr, nc);
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
      return moves;
    }

    if (type === 'k') {
      for (const [dr, dc] of KING_OFFSETS) {
        const nr = r + dr;
        const nc = c + dc;
        if (!isInside(nr, nc)) continue;
        const target = this.board[nr][nc];
        if (!target || target.color === enemy) {
          pushMove(nr, nc);
        }
      }

      // Castling
      const homeRow = color === 'w' ? 7 : 0;
      if (r === homeRow && c === 4 && !this.isSquareAttacked(homeRow, 4, enemy)) {
        const canKingSide = color === 'w' ? this.castling.wK : this.castling.bK;
        if (canKingSide) {
          const rook = this.board[homeRow][7];
          if (
            rook &&
            rook.color === color &&
            rook.type === 'r' &&
            !this.board[homeRow][5] &&
            !this.board[homeRow][6] &&
            !this.isSquareAttacked(homeRow, 5, enemy) &&
            !this.isSquareAttacked(homeRow, 6, enemy)
          ) {
            pushMove(homeRow, 6, { isCastle: 'K', captured: null });
          }
        }

        const canQueenSide = color === 'w' ? this.castling.wQ : this.castling.bQ;
        if (canQueenSide) {
          const rook = this.board[homeRow][0];
          if (
            rook &&
            rook.color === color &&
            rook.type === 'r' &&
            !this.board[homeRow][1] &&
            !this.board[homeRow][2] &&
            !this.board[homeRow][3] &&
            !this.isSquareAttacked(homeRow, 3, enemy) &&
            !this.isSquareAttacked(homeRow, 2, enemy)
          ) {
            pushMove(homeRow, 2, { isCastle: 'Q', captured: null });
          }
        }
      }
    }

    return moves;
  }

  _isMoveSafeForKing(move, color) {
    const { from, to, isEnPassant, isCastle } = move;
    const movingPiece = this.board[from.r][from.c];
    const targetPiece = this.board[to.r][to.c];

    let epPos = null;
    let epVictim = null;
    let rookFromC = -1;
    let rookToC = -1;
    let rookPiece = null;

    // Apply temporarily
    this.board[to.r][to.c] = movingPiece;
    this.board[from.r][from.c] = null;

    if (isEnPassant) {
      epPos = { r: from.r, c: to.c };
      epVictim = this.board[epPos.r][epPos.c];
      this.board[epPos.r][epPos.c] = null;
    } else if (isCastle) {
      rookFromC = isCastle === 'K' ? 7 : 0;
      rookToC = isCastle === 'K' ? 5 : 3;
      rookPiece = this.board[from.r][rookFromC];
      this.board[from.r][rookToC] = rookPiece;
      this.board[from.r][rookFromC] = null;
    }

    const inCheck = this.isInCheck(color);

    // Restore
    this.board[from.r][from.c] = movingPiece;
    this.board[to.r][to.c] = targetPiece;
    if (isEnPassant && epPos) {
      this.board[epPos.r][epPos.c] = epVictim;
    } else if (isCastle) {
      this.board[from.r][rookFromC] = rookPiece;
      this.board[from.r][rookToC] = null;
    }

    return !inCheck;
  }

  makeMove({ from, to, promotion = 'q' }) {
    if (this.status !== 'playing' || !from || !to) return null;
    if (!isInside(from.r, from.c) || !isInside(to.r, to.c)) return null;

    const legalMoves = this.getLegalMoves(from.r, from.c);
    const chosen = legalMoves.find((m) => m.to.r === to.r && m.to.c === to.c);
    if (!chosen) return null;

    const promoType = chosen.requiresPromotion
      ? (PROMOTION_PIECES.includes(promotion) ? promotion : 'q')
      : null;

    // Build SAN disambiguation BEFORE mutating the board
    const sanBase = this._buildSanBase(chosen, promoType);

    const movingColor = this.turn;
    const movingPiece = this.board[from.r][from.c];
    const capturedPos = chosen.isEnPassant ? { r: from.r, c: to.c } : { r: to.r, c: to.c };
    const capturedPiece = chosen.isCapture ? clonePiece(this.board[capturedPos.r][capturedPos.c]) : null;

    const undoSnapshot = {
      from: { r: from.r, c: from.c },
      to: { r: to.r, c: to.c },
      movedPiece: clonePiece(movingPiece),
      capturedPiece,
      capturedPos: capturedPiece ? capturedPos : null,
      isCastle: chosen.isCastle,
      isEnPassant: chosen.isEnPassant,
      prevCastling: { ...this.castling },
      prevEnPassantTarget: this.enPassantTarget ? { ...this.enPassantTarget } : null,
      prevHalfmoveClock: this.halfmoveClock,
      prevFullmoveNumber: this.fullmoveNumber,
      prevStatus: this.status,
      prevWinner: this.winner,
      prevEndReason: this.endReason,
      prevTurn: this.turn,
      positionKeyAfter: '',
    };

    // Mutate board
    this.board[from.r][from.c] = null;
    if (chosen.isEnPassant) {
      this.board[capturedPos.r][capturedPos.c] = null;
    }
    this.board[to.r][to.c] = promoType
      ? { color: movingColor, type: promoType }
      : { color: movingColor, type: movingPiece.type };

    if (chosen.isCastle) {
      const rookFromC = chosen.isCastle === 'K' ? 7 : 0;
      const rookToC = chosen.isCastle === 'K' ? 5 : 3;
      this.board[from.r][rookToC] = this.board[from.r][rookFromC];
      this.board[from.r][rookFromC] = null;
    }

    // Update captured list
    if (capturedPiece) {
      this.captured[movingColor].push(capturedPiece.type);
    }

    // Update castling rights
    this._updateCastlingRights(from, to, movingPiece, capturedPos, capturedPiece);

    // Update en passant target
    if (movingPiece.type === 'p' && Math.abs(to.r - from.r) === 2) {
      this.enPassantTarget = { r: (from.r + to.r) / 2, c: from.c };
    } else {
      this.enPassantTarget = null;
    }

    // Update clocks
    if (movingPiece.type === 'p' || capturedPiece) {
      this.halfmoveClock = 0;
    } else {
      this.halfmoveClock += 1;
    }
    if (movingColor === 'b') {
      this.fullmoveNumber += 1;
    }

    // Switch turn
    this.turn = opponentOf(movingColor);

    // Track threefold repetition
    const posKey = this._getPositionKey();
    undoSnapshot.positionKeyAfter = posKey;
    this._positionCounts.set(posKey, (this._positionCounts.get(posKey) || 0) + 1);

    // Evaluate check / checkmate / stalemate / draws
    this._evaluateGameStatus();

    const suffix =
      this.status === 'checkmate'
        ? '#'
        : this.isInCheck(this.turn)
          ? '+'
          : '';

    const moveRecord = {
      from: { r: from.r, c: from.c },
      to: { r: to.r, c: to.c },
      color: movingColor,
      piece: movingPiece.type,
      captured: capturedPiece ? capturedPiece.type : null,
      promotion: promoType,
      isCapture: Boolean(capturedPiece),
      isCastle: chosen.isCastle,
      isEnPassant: chosen.isEnPassant,
      notation: `${sanBase}${suffix}`,
    };

    this.moveHistory.push(moveRecord);
    this._undoStack.push(undoSnapshot);

    return {
      move: { ...moveRecord, from: { ...moveRecord.from }, to: { ...moveRecord.to } },
      state: this.getState(),
    };
  }

  undo() {
    if (this._undoStack.length === 0) return null;
    const snap = this._undoStack.pop();
    const undoneMove = this.moveHistory.pop();

    // Decrement repetition count
    if (snap.positionKeyAfter) {
      const cnt = this._positionCounts.get(snap.positionKeyAfter) || 0;
      if (cnt <= 1) {
        this._positionCounts.delete(snap.positionKeyAfter);
      } else {
        this._positionCounts.set(snap.positionKeyAfter, cnt - 1);
      }
    }

    // Restore board
    this.board[snap.from.r][snap.from.c] = clonePiece(snap.movedPiece);
    this.board[snap.to.r][snap.to.c] = null;

    if (snap.capturedPiece && snap.capturedPos) {
      this.board[snap.capturedPos.r][snap.capturedPos.c] = clonePiece(snap.capturedPiece);
      this.captured[snap.prevTurn].pop();
    }

    if (snap.isCastle) {
      const rookFromC = snap.isCastle === 'K' ? 7 : 0;
      const rookToC = snap.isCastle === 'K' ? 5 : 3;
      this.board[snap.from.r][rookFromC] = this.board[snap.from.r][rookToC];
      this.board[snap.from.r][rookToC] = null;
    }

    this.turn = snap.prevTurn;
    this.castling = { ...snap.prevCastling };
    this.enPassantTarget = snap.prevEnPassantTarget ? { ...snap.prevEnPassantTarget } : null;
    this.halfmoveClock = snap.prevHalfmoveClock;
    this.fullmoveNumber = snap.prevFullmoveNumber;
    this.status = snap.prevStatus;
    this.winner = snap.prevWinner;
    this.endReason = snap.prevEndReason;

    return undoneMove;
  }

  replayMoves(moves = []) {
    this.reset();
    if (!Array.isArray(moves)) return this.getState();

    for (let i = 0; i < moves.length; i += 1) {
      const item = moves[i];
      if (!item) continue;
      const from = item.from || { r: item.fromR, c: item.fromC };
      const to = item.to || { r: item.toR, c: item.toC };
      const promotion = item.promotion || 'q';
      const result = this.makeMove({ from, to, promotion });
      if (!result) break;
    }

    return this.getState();
  }

  getState() {
    const inCheck = this.isInCheck(this.turn);
    const inCheckColor = inCheck ? this.turn : null;
    const kingInCheckPos = inCheck ? this.getKingPos(this.turn) : null;
    const lastMove = this.moveHistory.length > 0
      ? {
          ...this.moveHistory[this.moveHistory.length - 1],
          from: { ...this.moveHistory[this.moveHistory.length - 1].from },
          to: { ...this.moveHistory[this.moveHistory.length - 1].to },
        }
      : null;

    return {
      board: this.getBoard(),
      turn: this.turn,
      status: this.status,
      winner: this.winner,
      endReason: this.endReason,
      inCheckColor,
      kingInCheckPos,
      lastMove,
      captured: {
        w: this.captured.w.slice(),
        b: this.captured.b.slice(),
      },
      moveHistory: this.moveHistory.map((m) => ({
        ...m,
        from: { ...m.from },
        to: { ...m.to },
      })),
      halfmoveClock: this.halfmoveClock,
      fullmoveNumber: this.fullmoveNumber,
      moveCount: this.moveHistory.length,
      canUndo: this.moveHistory.length > 0,
      castling: { ...this.castling },
      enPassantTarget: this.enPassantTarget ? { ...this.enPassantTarget } : null,
    };
  }

  _updateCastlingRights(from, to, movingPiece, capturedPos, capturedPiece) {
    if (movingPiece.type === 'k') {
      if (movingPiece.color === 'w') {
        this.castling.wK = false;
        this.castling.wQ = false;
      } else {
        this.castling.bK = false;
        this.castling.bQ = false;
      }
    }

    if (movingPiece.type === 'r') {
      if (from.r === 7 && from.c === 7) this.castling.wK = false;
      if (from.r === 7 && from.c === 0) this.castling.wQ = false;
      if (from.r === 0 && from.c === 7) this.castling.bK = false;
      if (from.r === 0 && from.c === 0) this.castling.bQ = false;
    }

    if (capturedPiece && capturedPiece.type === 'r') {
      if (capturedPos.r === 7 && capturedPos.c === 7) this.castling.wK = false;
      if (capturedPos.r === 7 && capturedPos.c === 0) this.castling.wQ = false;
      if (capturedPos.r === 0 && capturedPos.c === 7) this.castling.bK = false;
      if (capturedPos.r === 0 && capturedPos.c === 0) this.castling.bQ = false;
    }
  }

  _evaluateGameStatus() {
    const legalMoves = this._generateAllLegalMovesForColor(this.turn);
    if (legalMoves.length === 0) {
      if (this.isInCheck(this.turn)) {
        this.status = 'checkmate';
        this.winner = opponentOf(this.turn);
        this.endReason = 'checkmate';
      } else {
        this.status = 'stalemate';
        this.winner = 'DRAW';
        this.endReason = 'stalemate';
      }
      return;
    }

    if (this._isInsufficientMaterial()) {
      this.status = 'draw';
      this.winner = 'DRAW';
      this.endReason = 'insufficient';
      return;
    }

    const currentKey = this._getPositionKey();
    if ((this._positionCounts.get(currentKey) || 0) >= 3) {
      this.status = 'draw';
      this.winner = 'DRAW';
      this.endReason = 'threefold';
      return;
    }

    if (this.halfmoveClock >= 100) {
      this.status = 'draw';
      this.winner = 'DRAW';
      this.endReason = 'fifty-move';
      return;
    }

    this.status = 'playing';
    this.winner = null;
    this.endReason = null;
  }

  _isInsufficientMaterial() {
    const pieces = [];
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const p = this.board[r][c];
        if (p && p.type !== 'k') {
          pieces.push({ ...p, r, c });
        }
      }
    }

    // K vs K
    if (pieces.length === 0) return true;

    // K+B vs K or K+N vs K
    if (pieces.length === 1) {
      return pieces[0].type === 'b' || pieces[0].type === 'n';
    }

    // K+B vs K+B (same-colored bishops)
    if (pieces.length === 2 && pieces[0].type === 'b' && pieces[1].type === 'b') {
      const sqColor0 = (pieces[0].r + pieces[0].c) % 2;
      const sqColor1 = (pieces[1].r + pieces[1].c) % 2;
      return sqColor0 === sqColor1;
    }

    return false;
  }

  _hasLegalEnPassantCapture() {
    if (!this.enPassantTarget) return false;
    const ep = this.enPassantTarget;
    const pawnRow = this.turn === 'w' ? ep.r + 1 : ep.r - 1;
    if (!isInside(pawnRow, ep.c)) return false;

    for (const dc of [-1, 1]) {
      const pc = ep.c + dc;
      if (!isInside(pawnRow, pc)) continue;
      const p = this.board[pawnRow][pc];
      if (p && p.color === this.turn && p.type === 'p') {
        const moves = this._generateLegalMovesForPiece(pawnRow, pc, p);
        if (moves.some((m) => m.isEnPassant)) {
          return true;
        }
      }
    }
    return false;
  }

  _getPositionKey() {
    let boardStr = '';
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        const p = this.board[r][c];
        if (!p) {
          boardStr += '.';
        } else {
          boardStr += p.color === 'w' ? p.type.toUpperCase() : p.type;
        }
      }
    }

    const castlingStr =
      (this.castling.wK ? 'K' : '') +
      (this.castling.wQ ? 'Q' : '') +
      (this.castling.bK ? 'k' : '') +
      (this.castling.bQ ? 'q' : '') || '-';

    const epStr = this._hasLegalEnPassantCapture()
      ? coordToAlgebraic(this.enPassantTarget.r, this.enPassantTarget.c)
      : '-';

    return `${boardStr}|${this.turn}|${castlingStr}|${epStr}`;
  }

  _buildSanBase(move, promoType) {
    if (move.isCastle === 'K') return 'O-O';
    if (move.isCastle === 'Q') return 'O-O-O';

    const dest = coordToAlgebraic(move.to.r, move.to.c);
    if (move.piece.type === 'p') {
      const prefix = move.isCapture ? `${FILES[move.from.c]}x` : '';
      const promo = promoType ? `=${promoType.toUpperCase()}` : '';
      return `${prefix}${dest}${promo}`;
    }

    const pieceLetter = move.piece.type.toUpperCase();
    // Disambiguation for multiple identical pieces reaching the same square
    const others = [];
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        if (r === move.from.r && c === move.from.c) continue;
        const p = this.board[r][c];
        if (p && p.color === move.piece.color && p.type === move.piece.type) {
          const pMoves = this._generateLegalMovesForPiece(r, c, p);
          if (pMoves.some((m) => m.to.r === move.to.r && m.to.c === move.to.c)) {
            others.push({ r, c });
          }
        }
      }
    }

    let disambig = '';
    if (others.length > 0) {
      const sameFile = others.some((o) => o.c === move.from.c);
      const sameRank = others.some((o) => o.r === move.from.r);
      if (!sameFile) {
        disambig = FILES[move.from.c];
      } else if (!sameRank) {
        disambig = String(8 - move.from.r);
      } else {
        disambig = coordToAlgebraic(move.from.r, move.from.c);
      }
    }

    const captureMark = move.isCapture ? 'x' : '';
    return `${pieceLetter}${disambig}${captureMark}${dest}`;
  }
}
