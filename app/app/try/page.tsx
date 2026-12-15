import { QuickPage } from '../../components/home.tsx';
import { initialData } from '../../lib/initial.ts';

export const metadata = { title: 'Quick tug: try Tug in 10 minutes' };

export default async function Page() {
  return <><h1 className="tg-sr">Quick tug</h1><QuickPage initial={await initialData()} /></>;
}
