// =============================================================
//  profile.js — Perfil: progresso, nível do teste, áudios,
//  backup (exportar/importar) e diagnóstico do modo offline
// =============================================================

import { db, exportBackup, importBackup, readBackup, markBackupSaved, lastBackupAt, progressSummary, storageEstimate, requestPersistentStorage, dayKey, isMastered, CONTENT_KIND } from '../core/db.js';
import { getUnits } from '../core/content.js';
import { voiceName } from '../core/tts.js';
import { packStatus, downloadPacks, installedCount, refreshInstalled } from '../core/audio.js';
import { esc, icon, mount, toast, num, openSheet } from '../ui.js';
import { skillSummary, weakAreas } from '../core/weakness.js';

const APP_VERSION = '1.23.0';

/** 07/12/2026 (ou 07/12/2026 às 15:30). */
function fmtDate(iso, withTime = false) {
  const d = new Date(iso);
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return withTime ? `${date} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : date;
}

export async function renderProfile(root, ctx) {
  const [units, cards, phases, favorites, content, storage, persisted] = await Promise.all([
    getUnits(), db.getAll('flashcards'), db.getAll('phaseProgress'), db.getAll('favorites'), db.getAll('contentProgress'),
    storageEstimate(), navigator.storage?.persisted?.() ?? Promise.resolve(false),
  ]);
  const [packs, placementsAll] = await Promise.all([
    packStatus(), db.getAll('placementResults').then((all) => all.sort((a, b) => b.date - a.date)),
  ]);
  const lastPlacement = placementsAll[0] ?? null;
  // Desempenho real nos exercícios (últimos 30 dias x 30 anteriores) e pontos de reforço
  const [skills, weak] = await Promise.all([skillSummary(), weakAreas({ limit: 8 })]);
  // Backup: quando foi o último salvo neste iPhone
  const lastBackup = await lastBackupAt();
  const daysSince = lastBackup ? Math.floor((Date.now() - Date.parse(lastBackup)) / 86400000) : null;
  const backupStatus = lastBackup
    ? `Último backup: ${fmtDate(lastBackup)} (${daysSince === 0 ? 'hoje' : daysSince === 1 ? 'ontem' : `há ${daysSince} dias`})`
    : 'Nenhum backup salvo neste iPhone ainda';
  const skillRow = (k) => {
    if (k.rate === null) return `<div class="ea-row"><span class="ea-row-text"><span class="ea-row-title">${esc(k.titlePt)}</span><span class="ea-row-sub" style="display:block">Sem exercícios nos últimos 30 dias</span></span></div>`;
    const pct = Math.round(k.rate * 100);
    const delta = k.prevRate === null ? null : pct - Math.round(k.prevRate * 100);
    const trend = delta === null ? '' : delta > 0 ? `<span class="ea-trend up">+${delta} pts</span>` : delta < 0 ? `<span class="ea-trend down">${delta} pts</span>` : '<span class="ea-trend">estável</span>';
    const color = pct >= 80 ? 'var(--success)' : pct >= 60 ? '#B07A00' : 'var(--danger)';
    return `<div class="ea-row ea-skill-row"><span class="ea-row-text">
        <span class="ea-skill-head"><span class="ea-row-title">${esc(k.titlePt)}</span><span class="ea-skill-pct">${pct}% de acerto ${trend}</span></span>
        <span class="ea-skill-bar"><span style="width:${pct}%;background:${color}"></span></span>
        <span class="ea-row-sub" style="display:block">${num(k.total)} ${k.total === 1 ? 'resposta' : 'respostas'} nos últimos 30 dias</span>
      </span></div>`;
  };
  const totalPhases = units.reduce((n, u) => n + u.phases.length, 0);
  const mastered = cards.filter(isMastered).length;
  const passed = phases.filter((p) => p.passed).length;
  const doneOf = (kind) => content.filter((c) => c.kind === kind && c.completed).length;
  const swReady = Boolean(navigator.serviceWorker?.controller);
  const voice = voiceName();

  mount(root, `
    <div class="ea-hero" data-art="profile"><span class="ea-hud">Player 1</span><div class="ea-nav"><h1 class="ea-large-title">Perfil</h1></div></div>

    <div class="ea-grid2">
      <div class="ea-tile"><span class="ea-stat">${passed}</span><span class="ea-sub">de ${num(totalPhases)} fases da Trilha aprovadas</span></div>
      <div class="ea-tile"><span class="ea-stat">${mastered}</span><span class="ea-sub">${mastered === 1 ? 'cartão dominado' : 'cartões dominados'} de ${num(cards.length)}</span></div>
      <div class="ea-tile"><span class="ea-stat">${doneOf(CONTENT_KIND.GRAMMAR_TOPIC)}</span><span class="ea-sub">${doneOf(CONTENT_KIND.GRAMMAR_TOPIC) === 1 ? 'tópico de gramática concluído' : 'tópicos de gramática concluídos'}</span></div>
      <div class="ea-tile"><span class="ea-stat">${doneOf(CONTENT_KIND.READING_TEXT)}</span><span class="ea-sub">${doneOf(CONTENT_KIND.READING_TEXT) === 1 ? 'texto lido' : 'textos lidos'}</span></div>
      <div class="ea-tile"><span class="ea-stat">${doneOf(CONTENT_KIND.PHRASE)}</span><span class="ea-sub">${doneOf(CONTENT_KIND.PHRASE) === 1 ? 'frase dominada' : 'frases dominadas'}</span></div>
      <div class="ea-tile"><span class="ea-stat">${favorites.length}</span><span class="ea-sub">${favorites.length === 1 ? 'palavra favorita' : 'palavras favoritas'}</span></div>
    </div>

    <div class="ea-list">
      <a class="ea-row" href="#/teste-nivel"><span class="ea-row-icon" style="background:var(--accent)">${icon('test', 18)}</span><span class="ea-row-text"><span class="ea-row-title">Teste de Nível</span></span><span class="ea-row-detail">${lastPlacement ? esc(lastPlacement.overall) : 'Fazer'}</span><span class="ea-chev">${icon('chevron', 16)}</span></a>
    </div>

    <section class="ea-section"><p class="ea-section-title">Desempenho por habilidade</p>
      <div class="ea-list">${skills.map(skillRow).join('')}</div>
      <a class="ea-row ea-row-link" href="#/reforco" style="margin-top:8px;border-radius:14px"><span class="ea-row-icon" style="background:var(--danger)">${icon('target', 18)}</span><span class="ea-row-text"><span class="ea-row-title">Pontos de reforço</span><span class="ea-row-sub" style="display:block">${weak.length ? `${weak.length} ${weak.length === 1 ? 'assunto para treinar' : 'assuntos para treinar'}` : 'Nada pendente agora'}</span></span><span class="ea-chev">${icon('chevron', 16)}</span></a>
    </section>

    ${lastPlacement ? `<section class="ea-section"><p class="ea-section-title">Nível CEFR por habilidade (teste de nível)</p>
      <div class="ea-list">${[['grammar', 'Gramática'], ['reading', 'Leitura'], ['listening', 'Compreensão auditiva']].map(([k, label]) => `
        <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" style="display:block">${label}</span><span class="ea-row-sub" style="display:block">${placementsAll.map((p) => p.levels[k]).reverse().join(' → ')}</span></span><span class="ea-badge">${esc(lastPlacement.levels[k])}</span></div>`).join('')}
      </div></section>` : ''}

    <div><p class="ea-section-title">Áudios naturais</p>
      <div class="ea-list">
        <div class="ea-row"><span class="ea-row-icon" style="background:#6B3FC4">${icon('speaker', 18)}</span><span class="ea-row-text"><span class="ea-row-title" style="display:block">${packs.total ? `${packs.installed} de ${packs.total} pacotes no iPhone` : 'Ainda não publicados'}</span>
          <span class="ea-row-sub" style="display:block">${packs.total ? `${installedCount()} áudios prontos para uso offline` : 'Enquanto isso, o app usa a voz do iPhone.'}</span></span>
          ${packs.pending.length ? `<button class="ea-btn ea-btn-tinted" data-action="download" style="min-height:36px;padding:0 12px;font-size:.88rem">Baixar ${(packs.pendingBytes / 1048576).toFixed(0)} MB</button>` : ''}</div>
      </div>
      ${packs.pending.length ? '<p class="ea-foot" style="margin:8px 0 0 16px">Use Wi-Fi. Depois disso os áudios funcionam em modo avião.</p>' : ''}
    </div>

    <div><p class="ea-section-title">Backup do progresso</p>
      <div class="ea-list">
        <button class="ea-row" data-action="export"><span class="ea-row-icon" style="background:var(--accent)">${icon('download', 18)}</span><span class="ea-row-text"><span class="ea-row-title" style="display:block">Salvar backup</span><span class="ea-row-sub" style="display:block">${esc(backupStatus)}</span></span></button>
        <label class="ea-row" style="cursor:pointer"><span class="ea-row-icon" style="background:#2348D8">${icon('upload', 18)}</span><span class="ea-row-text"><span class="ea-row-title" style="display:block">Restaurar backup</span><span class="ea-row-sub" style="display:block">Mostra o conteúdo do arquivo antes de restaurar</span></span>
          <input type="file" accept="application/json,.json" data-change="import" style="position:absolute;opacity:0;width:1px;height:1px"></label>
      </div>
      <p class="ea-foot" style="margin:8px 0 0 16px">No iPhone, toque em "Salvar em Arquivos" e escolha o <strong>iCloud Drive</strong>: assim o backup não se perde se você trocar de aparelho ou apagar o app.</p>
    </div>

    <div><p class="ea-section-title">Diagnóstico</p>
      <div class="ea-list">
        <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title">Funciona sem internet</span></span><span class="ea-row-detail">${swReady ? 'Sim' : 'Abra de novo com internet'}</span></div>
        <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title">Armazenamento protegido</span></span><span class="ea-row-detail">${persisted ? 'Sim' : 'Não'}</span></div>
        <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title">Espaço usado</span></span><span class="ea-row-detail">${storage ? `${storage.usageMB.toFixed(1)} MB` : '—'}</span></div>
        <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title">Voz em inglês</span></span><span class="ea-row-detail" style="font-size:.88rem">${voice ? esc(voice) : 'Não encontrada'}</span></div>
        <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title">Versão</span></span><span class="ea-row-detail">${APP_VERSION}</span></div>
      </div>
      <p class="ea-foot" style="margin:8px 0 0 16px">Dica: para uma voz mais natural, baixe uma voz "Aprimorada" ou "Premium" em inglês (EUA) em Ajustes › Acessibilidade › Conteúdo Falado › Vozes.</p>
    </div>
    ${persisted ? '' : `<button class="ea-btn ea-btn-plain" data-action="persist">${icon('shield', 20)}Proteger meus dados</button>`}
  `, {
    export: async () => {
      const blob = await exportBackup();
      const name = `english-accelerator-backup-${dayKey()}.json`;
      const file = new File([blob], name, { type: 'application/json' });
      // No iPhone, a folha de compartilhamento permite "Salvar em Arquivos"
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Backup English Accelerator' });
          await markBackupSaved();
          toast('Backup salvo.');
          renderProfile(root, ctx);
          return;
        } catch (error) {
          if (error.name === 'AbortError') return;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      await markBackupSaved();
      toast('Backup salvo.');
      renderProfile(root, ctx);
    },
    import: async (el) => {
      const file = el.files?.[0];
      el.value = ''; // permite escolher o mesmo arquivo de novo
      if (!file) return;
      let backup;
      try {
        backup = await readBackup(file); // valida tudo antes de mexer em qualquer dado
      } catch (error) {
        toast(error.message || 'Não foi possível ler o arquivo.');
        return;
      }
      const now = await progressSummary();
      const pl = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
      const line = (s) => [pl(s.phasesPassed, 'fase', 'fases'), pl(s.cards, 'cartão', 'cartões'), pl(s.favorites, 'favorita', 'favoritas'), pl(s.answers, 'resposta', 'respostas')].join(' · ');
      openSheet(`
        <h2 class="ea-h2">Restaurar este backup?</h2>
        <p class="ea-sub">Backup de <strong>${esc(backup.exportedAt ? fmtDate(backup.exportedAt, true) : 'data desconhecida')}</strong></p>
        <div class="ea-list" style="margin-top:12px">
          <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" style="display:block">No arquivo</span><span class="ea-row-sub" style="display:block">${line(backup.summary)}</span></span></div>
          <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" style="display:block">Agora no iPhone (será substituído)</span><span class="ea-row-sub" style="display:block">${line(now)}</span></span></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:16px">
          <button class="ea-btn ea-btn-filled ea-btn-block" data-sheet="restore">Restaurar</button>
          <button class="ea-btn ea-btn-tinted ea-btn-block" data-close>Cancelar</button>
        </div>`, {
        restore: async (_btn, close) => {
          close();
          try {
            await importBackup(backup.payload);
            await refreshInstalled();
            toast('Backup restaurado.');
            renderProfile(root, ctx);
            // Aparelho novo: baixa as vozes que faltarem, em segundo plano
            if (navigator.onLine) downloadPacks().then(() => refreshInstalled()).catch(() => {});
          } catch (error) {
            toast(error.message || 'Não foi possível restaurar. Nada foi alterado.');
          }
        },
      });
    },
    download: async (el) => {
      el.disabled = true;
      try {
        await downloadPacks((done, total) => { el.textContent = `${done}/${total}…`; });
        toast('Áudios baixados. Já funcionam offline.');
      } catch (error) {
        toast(`Falha no download: ${error.message}. Tente de novo no Wi-Fi.`);
      }
      renderProfile(root, ctx);
    },
    persist: async () => {
      const ok = await requestPersistentStorage();
      toast(ok ? 'Dados protegidos.' : 'O iOS decide isso sozinho; use o app pelo ícone da Tela de Início.');
      renderProfile(root, ctx);
    },
  });
}
