import { EventEmitter } from 'node:events';

export function createEvents(write = (line) => console.log(line), exportEvent = () => {}) {
  const events = new EventEmitter();
  events.on('log', (event) => write(JSON.stringify(event)));
  events.on('log', exportEvent);

  return (event) => {
    try {
      events.emit('log', {
        timestamp: new Date().toISOString(),
        service: 'videoteca-api',
        level: 'info',
        ...event,
      });
    } catch {
      console.error('No se pudo registrar un evento de la aplicación.');
    }
  };
}
