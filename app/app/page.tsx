import { Home } from '../components/home.tsx';
import { initialData } from '../lib/initial.ts';

// Rendered on the server from cached chain data, refreshed every 15 s, so the first screen is never empty.
export const revalidate = 15;

export default async function Page() {
  return <Home initial={await initialData()} />;
}
