// الضوء عند الضغط: يبقى لحظة حتى لو كانت اللمسة سريعة
{
  const Q=".btn,#days button,.row button:not(:disabled),.so,#cupteams summary,.back,.team,button.big,.pick span";
  let b=null,t=0;
  const on=x=>{b=x;t=Date.now();x.classList.add("lit")},off=()=>{if(!b)return;const x=b;b=null;setTimeout(()=>x.classList.remove("lit"),Math.max(0,350-(Date.now()-t)))};
  addEventListener("pointerdown",e=>{const l=e.target.closest(".pick label");const x=l?l.querySelector("span"):e.target.closest(Q);if(x)on(x)});
  addEventListener("pointerup",off);addEventListener("pointercancel",off);
}
