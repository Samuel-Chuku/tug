import { notFound } from 'next/navigation';
import { MarketPage } from '../../../components/home.tsx';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  return <MarketPage id={id} />;
}
