import { QuickPage } from '../../components/home.tsx';
import { initialData } from '../../lib/initial.ts';

export const metadata = { title: 'Quick tug: try Tug in 10 minutes' };

export default async function Page() {
  const limit = Math.max(0, Math.min(20, Number(process.env.QUICK_TUGS_PER_DAY ?? 5) || 5));
  return <QuickPage initial={await initialData()} limit={limit} />;
}
