// Progressive disclosure. Never turns an observed cycle into a safety score.
export function presentMotion(result,{source='unverified',equipment=[]}={}){
 const observed=result?.status==='observed'&&Array.isArray(result.repetitions)&&result.repetitions.length>0;
 const synthetic=source==='synthetic';
 const title=synthetic?'Exemplo de demonstração':observed?'Movimento observado':'Não foi possível concluir a análise';
 const message=synthetic?'Dados inventados para experimentar a ferramenta.':observed?'Foram identificados ciclos de movimento. A técnica não foi avaliada.':'O movimento pode não estar suficientemente visível ou o vídeo pode estar incompleto.';
 const action=synthetic?'Experimentar outro exercício':observed?'Rever com o profissional':'Confirmar o enquadramento e tentar novamente';
 return {title,message,action,count:observed?result.repetitions.length:null,sourceLabel:synthetic?'Dados sintéticos':source==='video'?'Vídeo local experimental':'Dados importados, origem não verificada',professional:{coverage:result?.coverage??null,metrics:result?.repetitions??[],equipment,limitations:result?.limitations??[]}};
}
