import { serve, type Order } from "./kitchen";

// Several seconds of computing, away from the page, so that the menu stays smooth meanwhile.
const post = (self as unknown as Worker).postMessage.bind(self);

self.onmessage = ({ data: { id, order } }: MessageEvent<{ id: number; order: Order }>): void => {
  const waves = serve(order);
  post({ id, waves }, waves.map((w) => w.buffer));
};
