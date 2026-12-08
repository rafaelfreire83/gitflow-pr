'use strict';

// Texts of the pages (gpr ui and gpr check --web). The terminal stays in English.
// Language: GITFLOW_PR_LANG (en or pt), otherwise the browser's language, otherwise the system's.

const MSG = {
  en: {
    raw: '{e}',

    // page header and tabs
    reposGithub: '{n} repositories selected on GitHub',
    noReposYet: 'No repositories yet: choose them in the Repositories tab',
    tabRepos: 'Repositories',
    reposFilter: 'Filter, e.g. owner or name',
    reposSave: 'Save selection',
    reposHint: 'Tick the repositories gitflow-pr works with. The list comes from your GitHub account; no clone or folder needed.',
    reposSelectShown: 'tick all shown',
    reposClearShown: 'untick all shown',
    reposUseFolder: 'use the local folder instead',
    reposUseFolderTitle: 'Forget the selection and use the clones in the folder again',
    reposLoading: 'Loading your repositories from GitHub...',
    reposSavedIn: 'The selection is saved on this computer in {file}',
    reposPrivate: 'private',
    reposArchived: 'archived',
    reposNone: 'No repository matches the filter.',
    reposIn: '{n} repositories in',
    stop: 'stop',
    stopTitle: 'Stop the gitflow-pr server',
    themeLight: 'light mode',
    themeDark: 'dark mode',
    tabBranches: 'Branches',
    tabRelease: 'Release',
    search: 'Search',
    hintCheck: 'Issue keys or branch names, separated by spaces or commas. Suggestions come from the branches of your repositories.',
    loadingBranches: 'Loading branches...',
    branchesLoaded: '{b} branches in {r} repositories · ',
    refresh: 'refresh',
    branchesFailed: 'Could not load branches for suggestions.',
    nBranches: '{n} branches',
    nRepos: '{n} repositories',
    searchAgain: 'Search again',
    remove: 'Remove',
    clear: 'clear',
    searching: 'Searching {q}...',
    doneIn: 'Done in {s} s',
    updated: '(updated)',
    stopped: 'gitflow-pr stopped',
    stoppedText: 'You can close this tab. Open the icon or run {cmd} to start it again.',

    // release tab
    versionPlaceholder: 'Release version, e.g. 1.4.0',
    showPlan: 'Show plan',
    hintRelease: 'Creates {branch} from {develop} and opens a pull request to {main} in every repository that changed. Showing the plan changes nothing; you confirm before anything is created.',
    allowPatch: 'allow a patch version (X.Y.Z with Z > 0)',
    analyzing: 'Analyzing {b}...',
    analysisTook: 'Analysis took {s} s',
    planMeta: '{develop} → {main} · {todo} of {total} repositories get a release branch and a pull request',
    headsUp: 'Heads up:',
    thRepo: 'Repository',
    thAction: 'Action',
    thDetails: 'Details',
    thKeys: 'Issue keys',
    thPr: 'Pull request',
    'act:create branch + PR': 'create branch + PR',
    'act:open PR': 'open PR',
    'act:already done': 'already done',
    'act:no changes': 'no changes',
    'act:blocked': 'blocked',
    'act:skip': 'skip',
    'act:left out': 'left out',
    thInclude: 'Include',
    includeTitle: 'Include this repository in the release',
    selectedCount: '{n} of {total} repositories selected',
    actError: 'error',
    openPrLink: 'open PR',
    keysInRelease: 'Issue keys in this release: ',
    keysHint: 'Compare them with the release version in your issue tracker before creating.',
    nothingToCreate: 'Nothing to create.',
    confirmText: 'This creates {b} and opens a pull request to {main} in {n} repositories. Nothing is merged and no tag is created. Type {v} to confirm:',
    createRelease: 'Create release',
    creating: 'Creating {b}...',
    prsOpened: '{n} pull request(s) opened.',
    someFailed: ' Some repositories failed, see below.',
    nextSteps: 'Next: review and merge them into {main}, deploy, then tag {tag}.',

    // main -> develop tab
    tabSync: 'Main → develop',
    syncHint: 'Commits that are in {main} but not in {develop}, such as a hotfix that was never merged back. Read-only.',
    syncCheck: 'Check',
    syncChecking: 'Comparing {main} with {develop}...',
    syncSummary: '{n} of {total} repositories have commits in {main} that are not in {develop} · {s} s',
    syncUpToDate: 'up to date',
    syncAhead: '{n} commit(s) not in {develop}',
    syncNoPr: 'no PR back to {develop}',
    syncOpenPr: 'open a PR',
    syncMore: '... and {n} more',
    syncMerge: 'merge',
    syncCantCompare: 'could not compare {main} with {develop}',
    thStatus: 'Status',
    thCommits: 'Commits in {main} not in {develop}',
    thBackPr: 'Back to {develop}',

    // check results
    noBranch: 'no branch',
    noPr: 'no PR',
    'pr:open': 'open',
    'pr:merged': 'merged',
    'pr:closed': 'closed',
    'pr:draft': 'draft',
    approvals: '{n} approval(s)',
    moreRequired: 'more required',
    changesRequested: 'changes requested: {who}',
    noDev: 'no {develop}',
    inDev: 'in {develop}',
    notInDev: '{n} commit(s) not in {develop}',
    behind: '{n} behind',
    checkedOut: 'checked out',
    noBranchIn: 'No branch in: {list}',
    errorX: 'error: {e}',
    thBranch: 'Branch',
    thLastCommit: 'Last commit',
    thReviews: 'Reviews',
    thInDev: 'In {develop}?',
    thLocal: 'Local',
    noRepoHasBranch: 'No repository has this branch.',
    namesDiffer: 'the branch has different names across repositories:',
    jiraTitle: 'Open {k} in Jira',
    summary: '{n} of {total} repositories have the branch · compared with {develop} · {s} s',
    badgeOpen: '{n} open PR(s)',
    badgeNoPr: '{n} without PR',
    badgeUnapproved: '{n} not approved',
    badgeNotInDev: '{n} not in {develop}',
    badgeNames: 'names differ',
    expandAll: 'expand all',
    collapseAll: 'collapse all',

    // messages from the server
    errTypeQuery: 'Type an issue key or a branch name.',
    errTooMany: 'Up to 20 keys or branches at a time.',
    errSearch: 'Search failed',
    errInvalidVersion: 'Invalid version: use X.Y.Z, e.g. 1.4.0',
    errHotfix: '{v} looks like a hotfix (patch > 0). In git flow, hotfixes start from {main} in a hotfix/ branch. If this really is a release, allow patch versions.',
    errBusy: 'A release is already being created. Wait for it to finish.',
    errNothingNow: 'Nothing to create any more. Show the plan again.',
    detNoDevelop: 'no {develop} branch',
    detCantCompare: 'could not compare {main} with {develop}',
    detTag: 'tag {tag} already exists',
    detNothing: '{develop} has nothing that {main} does not',
    detCommits: '{n} commit(s) from {develop}',
    detNoFiles: 'no file differs from {main} ({n} commit(s) without changes, such as merging {main} back)',
    detFailed: 'failed',
    detLeftOut: 'left out of this release ({n} commit(s) from {develop})',
    errUnknownRepo: 'Unknown repository: {name}. Repositories: {list}',
    errNoneSelected: 'Select at least one repository.',
    warnBehind: '{repo}: {main} has {n} commit(s) not merged back into {develop}. Merge {main} into {develop} before starting a new release.',
    warnOtherPr: '{repo}: another pull request to {main} is open: {pr}',
    resBranchError: 'error creating the branch',
    resPrFailed: 'branch ok, pull request failed: {e}',

    // error page of the icon
    startFailed: 'gitflow-pr could not start',
    startFailedHint: 'Fix the problem above and open the icon again. To see more details, run {cmd} in a terminal.',
  },

  pt: {
    reposIn: '{n} repositórios em',
    reposGithub: '{n} repositórios selecionados no GitHub',
    noReposYet: 'Nenhum repositório ainda: escolha na aba Repositórios',
    tabRepos: 'Repositórios',
    reposFilter: 'Filtrar, ex.: dono ou nome',
    reposSave: 'Salvar seleção',
    reposHint: 'Marque os repositórios com que o gitflow-pr vai trabalhar. A lista vem da sua conta do GitHub; não precisa de clone nem de pasta.',
    reposSelectShown: 'marcar todos da lista',
    reposClearShown: 'desmarcar todos da lista',
    reposUseFolder: 'usar a pasta local',
    reposUseFolderTitle: 'Esquecer a seleção e voltar a usar os clones da pasta',
    reposLoading: 'Carregando seus repositórios do GitHub...',
    reposSavedIn: 'A seleção fica salva neste computador em {file}',
    reposPrivate: 'privado',
    reposArchived: 'arquivado',
    reposNone: 'Nenhum repositório corresponde ao filtro.',
    stop: 'parar',
    stopTitle: 'Parar o servidor do gitflow-pr',
    themeLight: 'modo claro',
    themeDark: 'modo escuro',
    tabBranches: 'Branches',
    tabRelease: 'Release',
    search: 'Buscar',
    hintCheck: 'Chaves de issue ou nomes de branch, separados por espaço ou vírgula. As sugestões vêm das branches dos seus repositórios.',
    loadingBranches: 'Carregando branches...',
    branchesLoaded: '{b} branches em {r} repositórios · ',
    refresh: 'atualizar',
    branchesFailed: 'Não foi possível carregar as branches para as sugestões.',
    nBranches: '{n} branches',
    nRepos: '{n} repositórios',
    searchAgain: 'Buscar de novo',
    remove: 'Remover',
    clear: 'limpar',
    searching: 'Buscando {q}...',
    doneIn: 'Concluído em {s} s',
    updated: '(atualizado)',
    stopped: 'gitflow-pr parado',
    stoppedText: 'Pode fechar esta aba. Abra o ícone ou rode {cmd} para iniciar de novo.',

    versionPlaceholder: 'Versão da release, ex.: 1.4.0',
    showPlan: 'Ver plano',
    hintRelease: 'Cria a {branch} a partir da {develop} e abre um pull request para a {main} em cada repositório que mudou. Ver o plano não altera nada; você confirma antes de qualquer criação.',
    allowPatch: 'permitir versão de patch (X.Y.Z com Z > 0)',
    analyzing: 'Analisando {b}...',
    analysisTook: 'Análise feita em {s} s',
    planMeta: '{develop} → {main} · {todo} de {total} repositórios vão receber a branch de release e um pull request',
    headsUp: 'Atenção:',
    thRepo: 'Repositório',
    thAction: 'Ação',
    thDetails: 'Detalhes',
    thKeys: 'Issues',
    thPr: 'Pull request',
    'act:create branch + PR': 'criar branch + PR',
    'act:open PR': 'abrir PR',
    'act:already done': 'já feito',
    'act:no changes': 'sem mudanças',
    'act:blocked': 'bloqueado',
    'act:skip': 'ignorado',
    'act:left out': 'fora da release',
    thInclude: 'Incluir',
    includeTitle: 'Incluir este repositório na release',
    selectedCount: '{n} de {total} repositórios selecionados',
    actError: 'erro',
    openPrLink: 'ver PR',
    keysInRelease: 'Issues nesta release: ',
    keysHint: 'Confira com a versão da release no seu gerenciador de issues antes de criar.',
    nothingToCreate: 'Nada para criar.',
    confirmText: 'Isto cria a {b} e abre um pull request para a {main} em {n} repositórios. Nada é mergeado e nenhuma tag é criada. Digite {v} para confirmar:',
    createRelease: 'Criar release',
    creating: 'Criando {b}...',
    prsOpened: '{n} pull request(s) aberto(s).',
    someFailed: ' Alguns repositórios falharam, veja abaixo.',
    nextSteps: 'Próximo passo: revisar e mergear na {main}, fazer o deploy e criar a tag {tag}.',

    tabSync: 'Main → develop',
    syncHint: 'Commits que estão na {main} e não estão na {develop}, como um hotfix que não voltou. Só leitura.',
    syncCheck: 'Verificar',
    syncChecking: 'Comparando a {main} com a {develop}...',
    syncSummary: '{n} de {total} repositórios têm commits na {main} que não estão na {develop} · {s} s',
    syncUpToDate: 'em dia',
    syncAhead: '{n} commit(s) fora da {develop}',
    syncNoPr: 'sem PR de volta para a {develop}',
    syncOpenPr: 'abrir PR',
    syncMore: '... e mais {n}',
    syncMerge: 'merge',
    syncCantCompare: 'não foi possível comparar a {main} com a {develop}',
    thStatus: 'Situação',
    thCommits: 'Commits na {main} fora da {develop}',
    thBackPr: 'Volta para a {develop}',

    noBranch: 'sem branch',
    noPr: 'sem PR',
    'pr:open': 'aberto',
    'pr:merged': 'mergeado',
    'pr:closed': 'fechado',
    'pr:draft': 'rascunho',
    approvals: '{n} aprovação(ões)',
    moreRequired: 'faltam aprovações',
    changesRequested: 'alterações solicitadas: {who}',
    noDev: 'sem {develop}',
    inDev: 'na {develop}',
    notInDev: '{n} commit(s) fora da {develop}',
    behind: '{n} atrás',
    checkedOut: 'branch atual',
    noBranchIn: 'Sem a branch em: {list}',
    errorX: 'erro: {e}',
    thBranch: 'Branch',
    thLastCommit: 'Último commit',
    thReviews: 'Revisões',
    thInDev: 'Na {develop}?',
    thLocal: 'Local',
    noRepoHasBranch: 'Nenhum repositório tem esta branch.',
    namesDiffer: 'a branch tem nomes diferentes entre os repositórios:',
    jiraTitle: 'Abrir {k} no Jira',
    summary: '{n} de {total} repositórios têm a branch · comparado com a {develop} · {s} s',
    badgeOpen: '{n} PR(s) aberto(s)',
    badgeNoPr: '{n} sem PR',
    badgeUnapproved: '{n} sem aprovação',
    badgeNotInDev: '{n} fora da {develop}',
    badgeNames: 'nomes diferentes',
    expandAll: 'abrir todos',
    collapseAll: 'fechar todos',

    errTypeQuery: 'Digite uma chave de issue ou um nome de branch.',
    errTooMany: 'No máximo 20 chaves ou branches por vez.',
    errSearch: 'A busca falhou',
    errInvalidVersion: 'Versão inválida: use X.Y.Z, ex.: 1.4.0',
    errHotfix: '{v} parece um hotfix (patch > 0). No git flow, o hotfix sai da {main} numa branch hotfix/. Se for mesmo uma release, marque a opção de permitir versão de patch.',
    errBusy: 'Já existe uma release sendo criada. Espere terminar.',
    errNothingNow: 'Não há mais nada para criar. Veja o plano de novo.',
    detNoDevelop: 'sem a branch {develop}',
    detCantCompare: 'não foi possível comparar a {main} com a {develop}',
    detTag: 'a tag {tag} já existe',
    detNothing: 'a {develop} não tem nada que a {main} não tenha',
    detCommits: '{n} commit(s) da {develop}',
    detNoFiles: 'nenhum arquivo diferente da {main} ({n} commit(s) sem alteração, como a volta da {main})',
    detFailed: 'falhou',
    detLeftOut: 'fora desta release ({n} commit(s) da {develop})',
    errUnknownRepo: 'Repositório desconhecido: {name}. Repositórios: {list}',
    errNoneSelected: 'Selecione pelo menos um repositório.',
    warnBehind: '{repo}: a {main} tem {n} commit(s) que não voltaram para a {develop}. Faça o merge da {main} na {develop} antes de começar uma nova release.',
    warnOtherPr: '{repo}: há outro pull request aberto para a {main}: {pr}',
    resBranchError: 'erro ao criar a branch',
    resPrFailed: 'branch criada, mas o pull request falhou: {e}',

    startFailed: 'O gitflow-pr não conseguiu iniciar',
    startFailedHint: 'Corrija o problema acima e abra o ícone de novo. Para ver mais detalhes, rode {cmd} num terminal.',
  },
};

const LANGS = Object.keys(MSG);

function normalize(tag) {
  const l = String(tag || '').trim().toLowerCase().slice(0, 2);
  return LANGS.includes(l) ? l : '';
}

// Language from the environment or the system (for --web and the error page).
function envLang() {
  const forced = normalize(process.env.GITFLOW_PR_LANG);
  if (forced) return forced;
  let sys = '';
  try { sys = Intl.DateTimeFormat().resolvedOptions().locale; } catch { /* ignore */ }
  return normalize(sys || process.env.LANG) || 'en';
}

// Language for a page request: GITFLOW_PR_LANG wins, then the browser's Accept-Language.
function reqLang(req) {
  const forced = normalize(process.env.GITFLOW_PR_LANG);
  if (forced) return forced;
  const header = String((req && req.headers && req.headers['accept-language']) || '');
  for (const part of header.split(',')) {
    const l = normalize(part.split(';')[0]);
    if (l) return l;
  }
  return envLang();
}

function t(lang, key, vars) {
  const dict = MSG[lang] || MSG.en;
  const text = dict[key] !== undefined ? dict[key] : MSG.en[key] !== undefined ? MSG.en[key] : key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

// A message to show later in any language: { key, vars }.
const msg = (key, vars) => ({ key, vars: vars || {} });
const say = (lang, m) => (m && m.key ? t(lang, m.key, m.vars) : '');

// An Error that carries its message key, so the page can show it in its own language.
function fail(key, vars) {
  const err = new Error(t('en', key, vars));
  err.msg = msg(key, vars);
  return err;
}

module.exports = { MSG, t, msg, say, fail, envLang, reqLang };
