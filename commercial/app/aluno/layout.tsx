import type {ReactNode} from 'react';
import StudentOffersEntry from '../../components/StudentOffersEntry';
import {planSourceAlertEnabled} from '../../lib/student-plan-offers';
// Wraps every student page: adds nothing unless the personal plan is shown. The link to deliveries needs delivery on.
export default function StudentLayout({children}:{children:ReactNode}){return <>{planSourceAlertEnabled&&<StudentOffersEntry/>}{children}</>;}
