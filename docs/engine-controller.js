(function () {
  'use strict';

  window.StockfishController = class StockfishController {
    constructor(onState) {
      this.onState = onState;
      this.ready = false;
      this.failed = false;
      this.active = null;
      this.queue = [];
      this.generation = 0;
      this.start();
    }
    state(message, status = '') {
      this.onState?.(message, status);
    }
    get readyMessage() {
      return this.name + ' ready';
    }
    start() {
      this.name = 'Stockfish';
      const generation = ++this.generation;
      clearTimeout(this.startupTimer);
      this.startupTimer = setTimeout(() => {
        if (generation === this.generation && !this.ready) this.fail('Stockfish failed to load');
      }, 30000);
      try {
        this.worker = new Worker('stockfish-19-lite-single.js');
        this.worker.onmessage = (event) => {
          if (generation !== this.generation) return;
          String(event.data)
            .split(/\r?\n/)
            .forEach((line) => this.handle(line.trim()));
        };
        this.worker.onerror = () => {
          if (generation === this.generation) this.fail('Engine unavailable — serve this folder over HTTP');
        };
        this.worker.postMessage('uci');
      } catch {
        this.fail('Engine unavailable — serve this folder over HTTP');
      }
    }
    fail(message) {
      clearTimeout(this.startupTimer);
      this.failed = true;
      this.ready = false;
      this.worker?.terminate();
      this.state(message);
      this.rejectPending(message);
    }
    rejectPending(message) {
      this.queue.splice(0).forEach((job) => job.reject(new Error(message)));
      if (this.active) {
        clearTimeout(this.active.timer);
        this.active.reject(new Error(message));
        this.active = null;
      }
    }
    dispose(message = 'Stockfish stopped') {
      clearTimeout(this.startupTimer);
      this.generation++;
      this.worker?.terminate();
      this.rejectPending(message);
      this.ready = false;
    }
    restart(message = 'Stockfish restarted') {
      this.dispose(message);
      this.failed = false;
      this.state('Loading Stockfish…');
      this.start();
    }
    cancel() {
      if (this.active || this.queue.length) this.restart('Stockfish stopped');
    }
    // Keep the live worker warm between boards. Wait for the previous
    // bestmove before sending a new position, even during rapid navigation.
    stopLive() {
      this.queue.splice(0).forEach((job) => job.reject(new Error('Position changed')));
      if (!this.active || this.active.stopping) return;
      this.active.stopping = true;
      this.worker.postMessage('stop');
      this.active.timer = setTimeout(() => this.restart('Stockfish did not stop'), 3000);
    }
    handle(line) {
      if (line.startsWith('id name ')) {
        this.name = line.slice(8).replace(/ WASM$/, '');
        return;
      }
      // Stockfish 19 terminates after rejecting a UCI command.
      if (line.startsWith('info string CRITICAL ERROR')) {
        this.restart(
          'Stockfish rejected the command. ' + (line.split('Reason: ')[1] || 'Check the position.'),
        );
        return;
      }
      if (line === 'uciok') {
        clearTimeout(this.startupTimer);
        this.ready = true;
        this.state(this.readyMessage, 'ready');
        this.pump();
        return;
      }
      if (!this.active) return;
      if (line.startsWith('info ') && line.includes(' score ') && line.includes(' pv ')) {
        const scoreMatch = line.match(/score (cp|mate) (-?\d+)/);
        const pvMatch = line.match(/\spv\s+(.+)$/);
        const multiMatch = line.match(/multipv (\d+)/);
        if (scoreMatch && pvMatch) {
          const value = Number(scoreMatch[2]);
          let score = value;
          if (scoreMatch[1] === 'mate') score = Math.sign(score || 1) * (100000 - Math.abs(score) * 100);
          const rank = Number(multiMatch?.[1] || 1);
          const depth = Number(line.match(/\bdepth (\d+)/)?.[1]);
          const job = this.active;
          job.lines.set(rank, {
            score,
            kind: scoreMatch[1],
            value,
            pv: pvMatch[1].trim().split(/\s+/),
            depth,
          });
          // Stockfish can print a mix of new and previous depths mid-iteration.
          if (
            !job.stopping &&
            job.context.onUpdate &&
            rank === job.multiPV &&
            depth > (job.reportedDepth || 0)
          ) {
            const lines = Array.from({ length: rank }, (_, i) => job.lines.get(i + 1));
            if (lines.every((l) => l?.depth === depth)) {
              job.reportedDepth = depth;
              job.context.onUpdate(lines, depth);
            }
          }
        }
      }
      if (line.startsWith('bestmove ')) {
        const result = {
          bestMove: line.split(/\s+/)[1],
          lines: [...this.active.lines.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]),
        };
        clearTimeout(this.active.timer);
        this.active.resolve(result);
        this.active = null;
        this.pump();
      }
    }
    analyze(fen, depth = 9, multiPV = 1, skill = 20, context = {}) {
      if (this.failed) return Promise.reject(new Error('Engine unavailable'));
      return new Promise((resolve, reject) => {
        this.queue.push({ fen, depth, multiPV, skill, context, resolve, reject, lines: new Map() });
        this.pump();
      });
    }
    pump() {
      if (!this.ready || this.active || !this.queue.length) return;
      this.active = this.queue.shift();
      this.worker.postMessage(`setoption name MultiPV value ${this.active.multiPV}`);
      this.worker.postMessage(`setoption name Skill Level value ${this.active.skill}`);
      const { startFen, moves, moveTime } = this.active.context;
      const variant = Chess960.fileRights(startFen || this.active.fen);
      this.worker.postMessage('setoption name UCI_Chess960 value ' + variant);
      const position = startFen && moves?.length ? startFen + ' moves ' + moves.join(' ') : this.active.fen;
      this.worker.postMessage('position fen ' + position);
      if (this.active.context.infinite) {
        this.worker.postMessage('go infinite');
        return;
      }
      this.worker.postMessage('go depth ' + this.active.depth + (moveTime ? ' movetime ' + moveTime : ''));
      this.active.timer = setTimeout(
        () => this.restart('Stockfish search timed out'),
        (moveTime || 0) + (this.active.depth > 15 ? 180000 : 30000),
      );
    }
  };
})();
