// Navigation presentation only. All data access is independently authorized by server.
export type StudentArea='today'|'training'|'recovery'|'evolution'|'nutrition'|'plan'|'connect'|'checkin'|'progress'|'shopping';
export type CommercialArea='business'|'finance'|'crm'|'analytics';
export type NavItem<T extends string>={id:T;label:string;description:string};
export type StudentGroup={id:string;label:string;items:NavItem<StudentArea>[]};
const studentGroups:StudentGroup[]=[
 {id:'daily',label:'O meu dia',items:[{id:'today',label:'Hoje',description:'Resumo diário'},{id:'training',label:'Treino',description:'Plano e sessões'},{id:'nutrition',label:'Diário alimentar',description:'Registar refeições'},{id:'recovery',label:'Recuperação',description:'Registos privados'}]},
 {id:'food',label:'Alimentação',items:[{id:'plan',label:'Plano alimentar',description:'Consultar refeições'},{id:'shopping',label:'Compras',description:'Preparar ingredientes'}]},
 {id:'progress',label:'Evolução e apoio',items:[{id:'evolution',label:'Evolução',description:'Histórico de registos'},{id:'progress',label:'Fotografias',description:'Evolução visual privada'},{id:'connect',label:'Mensagens',description:'Contactar profissional'},{id:'checkin',label:'Check-ins',description:'Acompanhamento periódico'}]}
];
export function studentNavigation(enabled:readonly StudentArea[]):StudentGroup[]{
 return studentGroups.map(g=>({...g,items:g.items.filter(i=>enabled.includes(i.id)).map(i=>({...i}))})).filter(g=>g.items.length);
}
export const commercialItems:readonly (NavItem<CommercialArea>&{path:string})[]=[
 {id:'business',label:'Serviços e adesões',description:'Preços e renovações',path:'/negocio'},
 {id:'finance',label:'Finanças',description:'Recebimentos e saldos',path:'/negocio/financas'},
 {id:'crm',label:'CRM',description:'Contactos e propostas',path:'/negocio/crm'},
 {id:'analytics',label:'Indicadores',description:'Desempenho comercial',path:'/negocio/analytics'}
];
export type CommercialFlags={business:boolean;finance:boolean;crm:boolean;analytics:boolean;privatePortal:boolean};
export function commercialNavigation(flags:CommercialFlags,role:string,org:string){
 if(flags.privatePortal||!flags.business||!['owner','admin'].includes(role)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(org)||org==='00000000-0000-0000-0000-000000000000')return [];
 return commercialItems.filter(i=>i.id==='business'||i.id==='finance'&&flags.finance||i.id==='crm'&&flags.crm||i.id==='analytics'&&flags.analytics&&flags.finance&&flags.crm).map(i=>({...i,href:i.path+'?org='+encodeURIComponent(org)}));
}
