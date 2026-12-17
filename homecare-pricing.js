/* Fine Touch Home Care — tabela de precos (FT-019).
   Padrao abaixo; a tabela em uso fica no Supabase (homecare_settings, id "pricing") e e editada em /homecare-prices.
   Usado por homecare-quotes.html e homecare-prices.html. */
(function(){
const C0={
 foot:"",
 /* Tabela comercial definida pelo Fabinho em 2026-12-17. "both" = preco total dentro+fora por sq ft. */
 com:{v:2,out:.30,both:.50,door:6,high:1.3,onePrem:30,minOne:120,minRouteOut:65,minRouteBoth:85,minTripOut:75,minTripBoth:95,dW:10,dB:20,dM:0,xWalk:149,xSign:49,xAwn:75,xHard:8,xHardMin:49,
  ben:{w:{en:"Same day and time every week, before you open\nEntrance doors and handles detailed every visit\nPrice locked for 12 months",pt:"Mesmo dia e horário toda semana, antes de abrir\nPortas de entrada e puxadores detalhados em toda visita\nPreço travado por 12 meses"},
   b:{en:"Same day every other week, before you open\nEntrance doors and handles detailed every visit\nPrice locked for 12 months\nPriority booking for extra cleanings",pt:"Mesmo dia a cada duas semanas, antes de abrir\nPortas de entrada e puxadores detalhados em toda visita\nPreço travado por 12 meses\nPrioridade para limpezas extras"},
   m:{en:"Same day every month\nEntrance doors and handles detailed every visit",pt:"Mesmo dia todo mês\nPortas de entrada e puxadores detalhados em toda visita"}},
  terms:{en:"Billed monthly by card. No long-term commitment: cancel any time with 30 days' notice. Glass more than 12 ft high and paint or construction residue are quoted separately.",pt:"Cobrança mensal no cartão. Sem fidelidade: cancele quando quiser com 30 dias de aviso. Vidros acima de 3,5 m e resíduo de tinta ou obra são orçados à parte."}},
 /* Tabela residencial definida pelo Fabinho em 2026-12-17 (precos-base da 1a limpeza, sem desconto de plano). */
 res:{win:11,winOut:7,upper:1.25,big:18,slide:15,french:4,screen:3,track:4,hard:8,coat:3,memberFree:1,minOne:150,minPlan:99,offS:50,offQ:100,offM:150,entry:200,instN:11,
  gut1:149,gut2:199,solar:9,solarMin:149,pwDrive:149,pwLanai:149,soft1:349,soft2:449,
  ben:{s:{en:"Protective glass coating at every visit\nFree hard water stain removal\nPriority scheduling",pt:"Proteção do vidro (coating) em toda visita\nRemoção de manchas de água dura grátis\nPrioridade no agendamento"},
   q:{en:"Protective glass coating at every visit\nFree hard water stain removal\nPriority scheduling",pt:"Proteção do vidro (coating) em toda visita\nRemoção de manchas de água dura grátis\nPrioridade no agendamento"},
   m:{en:"Protective glass coating at every visit\nFree hard water stain removal\nPriority scheduling",pt:"Proteção do vidro (coating) em toda visita\nRemoção de manchas de água dura grátis\nPrioridade no agendamento"}},
  terms:{en:"Membership is billed in easy monthly payments. Extra services are charged once, on the first visit.",pt:"O plano é cobrado em parcelas mensais. Os serviços extras são cobrados uma vez, na primeira visita."}}
};
const clone=o=>JSON.parse(JSON.stringify(o));
function merge(base,over){const out=clone(base);if(!over||typeof over!=="object")return out;
  for(const k of Object.keys(over)){const v=over[k];if(v&&typeof v==="object"&&!Array.isArray(v)&&out[k]&&typeof out[k]==="object")out[k]=merge(out[k],v);else if(v!==undefined&&v!==null)out[k]=v;}return out;}
/* Campos editaveis. t: money ($), sqft ($ por sq ft), pct (%), mult (acrescimo % guardado como multiplicador), int, bool */
const FIELDS={
 res:[["Janelas (preço por janela)",[["winOut","Exterior Window Cleaning","money","por janela"],["win","Interior + Exterior Window Cleaning","money","por janela"],["big","Picture Window","money","por janela"],["slide","Sliding Glass Door","money","por porta"],["upper","Segundo andar","mult","acréscimo"],["french","French Window","money","adicional por janela"],["screen","Screen Cleaning","money","por tela"],["track","Track & Sill Detailing","money","por janela"],["coat","Glass Coating","money","por vidro"],["hard","Hard Water Stain Removal","money","por vidro"],["minOne","Mínimo avulso de Window Cleaning","money","por atendimento"]]],
  ["Serviços complementares (cobrados uma vez)",[["gut1","Gutter Cleaning — 1 andar","money",""],["gut2","Gutter Cleaning — 2 andares","money",""],["solar","Solar Panel Cleaning","money","por painel"],["solarMin","Solar Panel Cleaning — mínimo","money","por atendimento"],["pwDrive","Pressure Washing — Driveway","money",""],["pwLanai","Pressure Washing — Patio/Lanai","money",""],["soft1","House Soft Washing — 1 andar","money",""],["soft2","House Soft Washing — 2 andares","money",""]]],
  ["Planos e pagamento",[["offS","Semestral (2 visitas/ano)","money","desconto por visita"],["offQ","Trimestral (4 visitas/ano)","money","desconto por visita"],["offM","Mensal (12 visitas/ano)","money","desconto por visita"],["minPlan","Mínimo por visita no plano","money",""],["memberFree","Coating e água dura grátis no plano","bool",""],["entry","Entrada (1ª cobrança)","money",""],["instN","Parcelas do saldo do ano","int","vezes"]]]],
 com:[["Window Cleaning",[["out","Exterior Window Cleaning","sqft","por sq ft"],["both","Interior + Exterior Window Cleaning","sqft","por sq ft"],["door","Glass Door Detailing","money","adicional por porta"],["high","Vidros com acesso elevado","mult","acréscimo"],["onePrem","Atendimento avulso","pct","acréscimo"],["minOne","Mínimo avulso","money","por atendimento"]]],
  ["Valores mínimos recorrentes (aplicados depois do desconto)",[["minRouteOut","Dentro de rota — Exterior","money","por visita"],["minRouteBoth","Dentro de rota — Interior + exterior","money","por visita"],["minTripOut","Deslocamento exclusivo — Exterior","money","por visita"],["minTripBoth","Deslocamento exclusivo — Interior + exterior","money","por visita"]]],
  ["Serviços complementares (a partir de; editáveis na cotação)",[["xWalk","Sidewalk & Entrance Pressure Washing","money","a partir de"],["xSign","Sign Cleaning","money","a partir de"],["xAwn","Awning Cleaning","money","a partir de"],["xHard","Hard Water Stain Removal","money","por vidro"],["xHardMin","Hard Water Stain Removal — mínimo","money","por atendimento"]]],
  ["Planos recorrentes (desconto por visita)",[["dM","Mensal (12 visitas/ano)","pct","desconto"],["dB","Quinzenal (26 visitas/ano)","pct","desconto"],["dW","Semanal (52 visitas/ano)","pct","desconto"]]]]};
const BENS={res:[["s","Semestral"],["q","Trimestral"],["m","Mensal"]],com:[["w","Semanal"],["b","Quinzenal"],["m","Mensal"]]};
async function load(db){try{const r=await db.from("homecare_settings").select("data,updated_at").eq("id","pricing").maybeSingle();if(r.error||!r.data)return{data:null,error:r.error||null};return{data:r.data.data,updated_at:r.data.updated_at,error:null};}catch(e){return{data:null,error:e};}}
async function save(db,data){return db.from("homecare_settings").upsert({id:"pricing",data,updated_at:new Date().toISOString()});}
window.HC_PRICING={defaults:C0,FIELDS,BENS,merge,clone,load,save,effective:d=>merge(C0,d||{})};
})();
