import type {Metadata} from 'next';
import PlatformShell from '../platform-shell';
import {requireManagementPage} from '../management-auth';
import InstrumentDashboard from './instrument-dashboard';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Instrumentos e calibração | QIST'};
export default async function Page(){const user=await requireManagementPage('/instrumentos');return <PlatformShell current="instruments" owner={user.owner}><InstrumentDashboard/></PlatformShell>}
