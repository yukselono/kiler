/** Kaydırmayı bir kez kullanan ya da ipucunu kapatan kişiye ipucu bir daha gösterilmez (bu cihazda). */
export const SWIPE_LEARNED_KEY = "kiler:kaydirma-ogrenildi";

/**
 * Sayfa çizilmeden çalışır (app/layout.tsx): ipucu sunucunun HTML'inde hep vardır, öğrenmiş kişide bu işaretle baştan
 * gizlenir. Sonradan belirseydi altındakileri aşağı iter, o sırada yapılan dokunuş boşa giderdi.
 */
export const swipeLearnedScript = `(function(){var ok=true;try{ok=localStorage.getItem(${JSON.stringify(SWIPE_LEARNED_KEY)})==="1"}catch(e){}if(ok)document.documentElement.dataset.swipeLearned=""})()`;
