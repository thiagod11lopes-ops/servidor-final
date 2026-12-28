/** Abreviações do bate-papo para o setor caber em uma linha, sem reticências. */

const PREFIXOS: Array<[RegExp, string]> = [
  [/^divis[aã]o\b/i, 'Div.'],
  [/^departamento\b/i, 'Dep'],
  [/^se[cç][aã]o\b/i, 'Seç.'],
  [/^assessoria\b/i, 'Ass.'],
  [/^servi[cç]o\b/i, 'Serv.'],
  [/^gabinete\b/i, 'Gab.'],
  [/^n[uú]cleo\b/i, 'Núc.'],
  [/^centro\b/i, 'Ctr.'],
  [/^c[eé]lula\b/i, 'Cél.'],
  [/^instituto\b/i, 'Inst.'],
  [/^coordenadoria\b/i, 'Coord.'],
  [/^coordena[cç][aã]o\b/i, 'Coord.'],
  [/^secretaria\b/i, 'Secr.'],
]

const PAPEIS: Array<[RegExp, string]> = [
  [/^ordenador de despesa$/i, 'Ord. Despesa'],
  [/^confec[cç][aã]o de solemp$/i, 'Conf. Solemp'],
  [/^assinatura 1 solemp$/i, 'Assin. 1 Solemp'],
  [/^assinatura 2 solemp$/i, 'Assin. 2 Solemp'],
  [/^administrador$/i, 'Admin.'],
  [/^aguardando ne$/i, 'Aguard. NE'],
]

const PALAVRAS: Array<[RegExp, string]> = [
  [/\badministrativ[oa]s?\b/gi, 'Adm.'],
  [/\bseguran[cç]a\b/gi, 'Seg.'],
  [/\bpacientes?\b/gi, 'Pac.'],
  [/\batendimento\b/gi, 'Atend.'],
  [/\bavalia[cç][aã]o\b/gi, 'Aval.'],
  [/\bconformidade\b/gi, 'Conf.'],
  [/\bdesempenho\b/gi, 'Desemp.'],
  [/\bcontraintelig[eê]ncia\b/gi, 'Contraintel.'],
  [/\bintelig[eê]ncia\b/gi, 'Intel.'],
  [/\bespecialidades\b/gi, 'Esp.'],
  [/\bpedi[aá]tricas?\b/gi, 'Ped.'],
  [/\bprocedimentos\b/gi, 'Proc.'],
  [/\bcomplementares\b/gi, 'Compl.'],
  [/\binternos\b/gi, 'Int.'],
  [/\bambulat[oó]rio\b/gi, 'Amb.'],
  [/\bodontologia\b/gi, 'Odonto.'],
  [/\bhospitalar\b/gi, 'Hosp.'],
  [/\banest[eé]sicos?\b/gi, 'Anest.'],
  [/\bcredenciamentos\b/gi, 'Cred.'],
  [/\btratamento\b/gi, 'Trat.'],
  [/\bhiperb[aá]rico\b/gi, 'Hiperb.'],
  [/\bestimula[cç][aã]o\b/gi, 'Estim.'],
  [/\bcard[ií]aca\b/gi, 'Card.'],
  [/\binvasiva\b/gi, 'Inv.'],
  [/\bvigil[aâ]ncia\b/gi, 'Vigil.'],
  [/\bgest[aã]o\b/gi, 'Gest.'],
  [/\binforma[cç][aã]o\b/gi, 'Inf.'],
  [/\bdesenvolvimento\b/gi, 'Desenv.'],
  [/\binstitucional\b/gi, 'Inst.'],
  [/\bpesquisas\b/gi, 'Pesq.'],
  [/\bbiom[eé]dicas\b/gi, 'Bioméd.'],
  [/\bcomunica[cç][oõ]es\b/gi, 'Comun.'],
  [/\bexames\b/gi, 'Ex.'],
  [/\bprograma\b/gi, 'Prog.'],
]

const PREFIXO_CURTO =
  /^(Div\.|Dep|Seç\.|Ass\.|Serv\.|Gab\.|Núc\.|Ctr\.|Cél\.|Inst\.|Coord\.|Secr\.)\s+(de|da|do|dos|das)\s+/i

function limpar(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim()
}

export function abreviarNomeSetorChat(nome: string, nivel: 1 | 2 | 3 = 1): string {
  let texto = limpar(nome)
  if (!texto) return ''
  for (const [padrao, curto] of PREFIXOS) {
    if (padrao.test(texto)) {
      texto = texto.replace(padrao, curto)
      break
    }
  }
  if (nivel >= 2) texto = texto.replace(PREFIXO_CURTO, '$1 ')
  if (nivel >= 3) {
    for (const [padrao, curto] of PALAVRAS) texto = texto.replace(padrao, curto)
    texto = limpar(texto)
  }
  return texto
}

function abreviarPapelChat(papel: string, nivel: 1 | 2 | 3): string {
  const texto = limpar(papel)
  if (nivel < 2) return texto
  for (const [padrao, curto] of PAPEIS) {
    if (padrao.test(texto)) return curto
  }
  return texto
}

/** `Clínica · Divisão de Pesquisas` → partes já abreviadas. */
export function abreviarLinhaSetorChat(linha: string, nivel: 1 | 2 | 3 = 1): string {
  return limpar(linha)
    .split('·')
    .map((parte, index) => {
      const texto = limpar(parte)
      if (!texto) return ''
      if (index === 0) return abreviarPapelChat(texto, nivel)
      return abreviarNomeSetorChat(texto, nivel)
    })
    .filter(Boolean)
    .join(' · ')
}

export function textoMensagemChat(texto: string): string {
  return limpar(texto)
}

function juntar(setor: string, mensagem: string): string {
  if (!setor) return mensagem
  if (!mensagem) return setor
  return `${setor} · ${mensagem}`
}

function cabeNaLargura(
  texto: string,
  largura: number,
  medir: (valor: string) => number,
): boolean {
  if (largura <= 0) return true
  return medir(texto) <= largura
}

/**
 * Monta a linha do integrante e encurta até caber.
 * A mensagem cede espaço depois das abreviações do setor.
 */
export function ajustarLinhaChat(
  linhaSetor: string,
  mensagem: string,
  largura: number,
  medir: (valor: string) => number,
): string {
  const msgOriginal = textoMensagemChat(mensagem)
  const niveis: Array<1 | 2 | 3> = [1, 2, 3]
  let setor = abreviarLinhaSetorChat(linhaSetor, 1)

  for (const nivel of niveis) {
    setor = abreviarLinhaSetorChat(linhaSetor, nivel)
    const completa = juntar(setor, msgOriginal)
    if (cabeNaLargura(completa, largura, medir)) return completa
  }

  let msg = msgOriginal
  while (msg.length > 0) {
    msg = msg.slice(0, -1).trimEnd()
    const tentativa = juntar(setor, msg)
    if (cabeNaLargura(tentativa, largura, medir)) return tentativa
  }

  let partes = setor.split(' ')
  while (partes.length > 1) {
    partes = partes.slice(0, -1)
    const tentativa = partes.join(' ')
    if (cabeNaLargura(tentativa, largura, medir)) return tentativa
  }

  let curto = setor
  while (curto.length > 1 && !cabeNaLargura(curto, largura, medir)) {
    curto = curto.slice(0, -1)
  }
  return curto
}
