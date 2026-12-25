// The socket, with automatic reconnection.

import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';

export class Net {
  private socket: WebSocket | null = null;
  private retry = 0;
  private timer = 0;
  private stopped = true;
  private pinger = 0;
  /** Smoothed round trip in seconds. */
  rtt = 0.1;

  private readonly hello: () => ClientMessage;
  private readonly onMessage: (msg: ServerMessage) => void;
  private readonly onStatus: (online: boolean) => void;

  constructor(
    hello: () => ClientMessage,
    onMessage: (msg: ServerMessage) => void,
    onStatus: (online: boolean) => void,
  ) {
    this.hello = hello;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    // A phone coming back from a locked screen should not wait out the back-off.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !this.stopped && (!this.socket || this.socket.readyState > 1)) this.open();
    });
  }

  start(): void {
    this.stop();
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    clearInterval(this.pinger);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.onStatus(true);
  }

  send(msg: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  private open(): void {
    clearTimeout(this.timer);
    clearInterval(this.pinger);
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${scheme}://${location.host}/ws`);
    this.socket = socket;

    socket.onopen = () => {
      this.retry = 0;
      this.onStatus(true);
      this.send(this.hello());
      this.pinger = window.setInterval(() => this.send({ t: 'ping', n: performance.now() }), 2000);
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      const msg = JSON.parse(event.data) as ServerMessage;
      if (msg.t === 'pong') this.rtt = this.rtt * 0.7 + ((performance.now() - msg.n) / 1000) * 0.3;
      else this.onMessage(msg);
    };
    socket.onclose = () => {
      if (this.socket !== socket || this.stopped) return;
      clearInterval(this.pinger);
      this.onStatus(false);
      this.timer = window.setTimeout(() => this.open(), Math.min(4000, 400 * 2 ** this.retry++));
    };
  }
}
