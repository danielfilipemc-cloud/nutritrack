export function measurement(value:string, max:number, decimals:number):number|null {

 const input=value.trim();
 if (!input) return null;
 // Decimal measurements only. No scientific notation, hexadecimal or grouping separators.
 if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(input)) throw new Error("Indica um número decimal, sem separadores de milhares.");
 const n=Number(input.replace(',','.'));

 if (!Number.isFinite(n)||n<=0||n>max||Math.abs(n*10**decimals-Math.round(n*10**decimals))>1e-7) throw new Error("Medição fora dos limites ou precisão inválida.");

 return n;

}

export function validDate(value:string):boolean {

 return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;

}

export function validName(value:string,max=160) {return value.trim().length>=2&&value.trim().length<=max;}

