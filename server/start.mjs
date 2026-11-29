import { createTripServer } from './src/routes/trip-http.ts';

const port = Number(process.env.PORT ?? 3000);
const path = process.env.SQLITE_PATH ?? 'data/trips.sqlite';
const server = createTripServer(path);
server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Travel Planner API: http://127.0.0.1:${port}/api/v1/trips\n`);
});
