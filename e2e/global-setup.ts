import { startServer } from "./server";

export default async function globalSetup(): Promise<() => Promise<void>> {
  const server = await startServer(4317);
  return () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    server.close(() => resolve());
    return promise;
  };
}
