import PlatformShell from '../../platform-shell';
import ImportManager from './import-manager';
import { requireManagementPage } from '../../management-auth';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Importação de dados | QIST' };
export default async function ImportPage() {
  const identity = await requireManagementPage('/gestao/importacao');
  if (!identity.owner) redirect('/gestao/sem-acesso');
  return <PlatformShell current="access" owner><ImportManager /></PlatformShell>;
}
