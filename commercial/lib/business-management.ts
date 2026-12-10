// Commercial contract, independent of clinical records and payment processing.
export const businessPeriods={1:'Mensal',3:'Trimestral',6:'Semestral',12:'Anual'} as const;
export type Period=1|3|6|12;
export type Service={id:string;name:string;priceCents:number;months:Period;active:boolean;revision:number};
export type Agreement={id:string;clientId:string;serviceId:string;serviceName:string;priceCents:number;months:Period;startsOn:string;endsBefore:string;cancelled:boolean;revision:number};
export function commercialStatus(a:Agreement,day:string){return a.cancelled?'cancelled':day<a.startsOn?'scheduled':day>=a.endsBefore?'expired':'active';}
export function commercialSummary(rows:Agreement[],day:string){const active=rows.filter(a=>commercialStatus(a,day)==='active');return {active:active.length,scheduled:rows.filter(a=>commercialStatus(a,day)==='scheduled').length,expired:rows.filter(a=>commercialStatus(a,day)==='expired').length,cancelled:rows.filter(a=>a.cancelled).length,contractedCents:active.reduce((s,a)=>s+a.priceCents,0)};}
export function priceCents(raw:string){if(!/^\d{1,5}(?:[.,]\d{1,2})?$/.test(raw))throw Error('Preço inválido');const [w,f='']=raw.replace(',','.').split('.');return Number(w)*100+Number(f.padEnd(2,'0'));}
export const euros=(n:number)=>new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'}).format(n/100);
