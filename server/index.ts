import { createApp } from './app.ts';
import { getEnvSecret } from './modules/safety/index.ts';

const port = Number(getEnvSecret('PORT') ?? 3001);
const app = createApp();

app.listen(port, () => {
  console.log(`URL2video API server listening on http://localhost:${port}`);
});
