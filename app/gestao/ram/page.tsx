import PlatformShell from '../../platform-shell';
import {requireManagementPage} from '../../management-auth';
import RamApp from './ram-app';
export const dynamic='force-dynamic';
export default async function Page(){const user=await requireManagementPage('/gestao/ram');return <PlatformShell current="ram" owner={user.owner}><RamApp/></PlatformShell>;}
