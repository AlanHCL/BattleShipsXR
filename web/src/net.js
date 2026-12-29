// WebSocket connection that reconnects and reclaims its seat by itself.
const KEY = 'battleships-seat';

export function connect({ onMessage, onStatus }) {
  let socket;
  let delay = 500;
  let pending = null;

  const saved = () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
  const open = () => socket?.readyState === WebSocket.OPEN;
  const send = (msg) => open() && socket.send(JSON.stringify(msg));

  function start() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${scheme}://${location.host}/ws`);
    socket.onopen = () => {
      delay = 500;
      onStatus(true);
      const seat = saved();
      if (seat) send({ type: 'resume', ...seat });
      else if (pending) send(pending);
      pending = null;
    };
    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'joined') {
        sessionStorage.setItem(KEY, JSON.stringify({ code: msg.code, token: msg.token }));
      }
      onMessage(msg);
    };
    socket.onclose = () => {
      onStatus(false);
      setTimeout(start, delay);
      delay = Math.min(delay * 2, 8000);
    };
  }

  // Traffic also stops the free host from putting the server to sleep mid-game.
  setInterval(() => send({ type: 'ping' }), 20000);
  start();

  return {
    send,
    /** Sends now, or as soon as the connection is back. */
    request(msg) {
      if (open()) send(msg);
      else pending = msg;
    },
    forget: () => sessionStorage.removeItem(KEY),
    leave() {
      sessionStorage.removeItem(KEY);
      socket.close();
    },
  };
}
