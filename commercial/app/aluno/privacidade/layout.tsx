import type {ReactNode} from 'react';
import '../../local-diagnostics.css';
import LocalDiagnostics from '../../../components/LocalDiagnostics';
export const metadata={title:'Os meus dados — AURA',robots:{index:false,follow:false}};
export default function OwnPrivacyLayout({children}:{children:ReactNode}){return <>{children}{process.env.NEXT_PUBLIC_AURA_OBSERVABILITY==='1'&&<LocalDiagnostics/>}</>;}
