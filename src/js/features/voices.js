// =============================================================
//  voices.js — Pergunta antes de baixar as vozes naturais
//  O Safari não informa se o iPhone está no Wi-Fi ou no 4G, então
//  um download grande só começa com o "sim" do aluno. Atualizações
//  pequenas continuam automáticas para quem já aceitou.
// =============================================================

import { db } from '../core/db.js';
import { packStatus, downloadPacks } from '../core/audio.js';
import { openSheet, toast } from '../ui.js';

const SMALL = 10 * 1048576; // até 10 MB (pacote novo de uma atualização) não pergunta

async function download() {
  try {
    await downloadPacks();
    toast('Vozes naturais instaladas. O áudio agora funciona offline.');
  } catch (error) {
    console.warn('[áudio] download interrompido:', error);
    toast('O download das vozes parou. Ele continua na próxima abertura.');
  }
}

/** Chamado ao abrir o app e depois de restaurar um backup. */
export async function offerVoices() {
  try {
    if (!navigator.onLine || navigator.connection?.saveData) return;
    const { pending, pendingBytes, installed } = await packStatus();
    if (!pending.length) return;
    const choice = (await db.get('meta', 'audioChoice'))?.auto;
    if (choice === true || (installed > 0 && pendingBytes <= SMALL)) {
      await download();
      return;
    }
    if (choice === false) return; // disse "agora não": o botão continua em Perfil
    if (!document.getElementById('overlay').hidden) return; // há outro painel aberto: pergunta na próxima vez
    const choose = (auto) => db.put('meta', { key: 'audioChoice', auto });
    openSheet(`
      <h2 class="ea-h2">Baixar as vozes naturais?</h2>
      <p class="ea-sub">São ${Math.round(pendingBytes / 1048576)} MB, uma vez só. Depois, os áudios funcionam até em modo avião. De preferência, use o Wi-Fi.</p>
      <p class="ea-foot">Sem elas, o app usa a voz do iPhone, que é mais robótica.</p>
      <div style="display:flex;flex-direction:column;gap:10px;margin-top:16px">
        <button class="ea-btn ea-btn-filled ea-btn-block" data-sheet="yes">Baixar agora</button>
        <button class="ea-btn ea-btn-tinted ea-btn-block" data-sheet="no">Agora não</button>
      </div>`, {
      yes: async (_el, close) => { close(); await choose(true); toast('Baixando em segundo plano. Pode continuar usando o app.'); await download(); },
      no: async (_el, close) => { close(); await choose(false); toast('Tudo bem. Quando quiser, baixe em Perfil.'); },
    });
  } catch (error) {
    console.warn('[áudio] não foi possível verificar as vozes:', error);
  }
}
