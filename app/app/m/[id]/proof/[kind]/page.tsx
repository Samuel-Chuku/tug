import { notFound } from 'next/navigation';
import { ProofView } from '../../../../../components/proof.tsx';
export default async function Page({ params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params;
  if (!/^\d{1,20}$/.test(id) || (kind !== 'start' && kind !== 'final')) notFound();
  return <><h1 className="tg-sr">{kind === 'start' ? 'Starting' : 'Final'} prices proof, market #{id}</h1><ProofView id={id} kind={kind === 'start' ? 0 : 1} /></>;
}
