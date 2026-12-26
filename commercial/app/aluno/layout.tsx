import type {ReactNode} from 'react';
import StudentOffersEntry from '../../components/StudentOffersEntry';
import {studentPlanOffersEnabled} from '../../lib/student-plan-offers';
// Wraps every student page: adds nothing unless plan delivery is explicitly enabled.
export default function StudentLayout({children}:{children:ReactNode}){return <>{studentPlanOffersEnabled&&<StudentOffersEntry/>}{children}</>;}
