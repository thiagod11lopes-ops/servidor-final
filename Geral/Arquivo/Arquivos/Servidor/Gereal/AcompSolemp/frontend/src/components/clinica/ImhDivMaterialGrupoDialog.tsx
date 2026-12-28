import { useMemo, useState } from 'react'
import AddIcon from '@mui/icons-material/Add'
import { ConfirmarDescartePlanilhaDialog } from '@/components/clinica/ConfirmarDescartePlanilhaDialog'
import { Alert, Box, Button, MenuItem, Tab, Tabs, TextField, Tooltip } from '@mui/material'
import {
  PlanilhaEditSection,
  PlanilhaLinhaEditDialog,
  planilhaEditFieldSx,
  planilhaEditMultilineSx,
  planilhaEditSelectSlotProps,
} from '@/components/clinica/PlanilhaLinhaEditDialog'
import { formatCnpj } from '@/utils/format'
import {
  formatImhData,
  formatImhMoeda,
  formatImhNip,
  formatImhNumeroCp,
  formatImhQuantidade,
  formatImhUppercase,
  isPctIndenizarManualPorVinculo,
  isVinculoTitular,
  linhaImhValorIndenizarNumerico,
  normalizeImhVinculo,
  withRecalculatedImhLinha,
} from '@/utils/imhAbaForm'
import { formatValorBrasileiro } from '@/utils/consumoMaterialOds'
import {
  camposInvalidosPar,
  createEmptyParDraft,
  type CampoParInvalido,
  type ImhDivMaterialParDraft,
} from '@/utils/imhDivMaterialPar'
import type { ImhDivMaterialGrupo } from '@/utils/imhDivMaterialGrupo'
import type { DivMaterialLinha } from '@/utils/divMaterialForm'
import type { ImhAbaLinha } from '@/types'

type Draft = ImhDivMaterialParDraft

const VINCULOS = ['TITULAR', 'DEPENDENTE DIRETO', 'DEPENDENTE INDIRETO', 'PENSIONISTA', 'OUTROS']

interface Campo {
  id: CampoParInvalido | 'valorTotalIndenizar'
  label: string
  secao: 'imh' | 'div'
  get: (d: Draft) => string
  set?: (d: Draft, value: string) => Draft
  erros?: CampoParInvalido[]
  procedimento?: boolean
  multiline?: boolean
  readOnly?: (d: Draft) => boolean
  placeholder?: string
}

function alterarImh(d: Draft, patch: Partial<ImhAbaLinha>): Draft {
  const imh = withRecalculatedImhLinha({ ...d.imh, ...patch })
  return { ...d, imh, div: { ...d.div, valorTotal: imh.valorTotal || d.div.valorTotal } }
}

function alterarDiv(d: Draft, patch: Partial<DivMaterialLinha>): Draft {
  return { ...d, div: { ...d.div, ...patch } }
}

const texto = (value: string | undefined) => value ?? ''
const igual = (a: string | undefined, b: string | undefined) => texto(a).trim() === texto(b).trim()

function criarCampos(drafts: Draft[], clinicaSomenteLeitura: boolean): Campo[] {
  const campos: Campo[] = [
    {
      id: 'clinica',
      label: 'Clínica',
      secao: 'imh',
      get: (d) => d.clinica,
      set: (d, v) => ({ ...d, clinica: formatImhUppercase(v) }),
      readOnly: () => clinicaSomenteLeitura,
    },
    {
      id: 'numeroCp',
      label: 'Nº CP (ANEXO)',
      secao: 'imh',
      get: (d) => d.numeroCp,
      set: (d, v) => ({ ...d, numeroCp: formatImhNumeroCp(v) }),
    },
  ]

  const compartilhado = (opts: {
    id: CampoParInvalido
    divId: CampoParInvalido
    label: string
    divLabel: string
    imhKey: 'nip' | 'nomeUsuario' | 'data' | 'descricao'
    divKey: 'nip' | 'nomePaciente' | 'dataProcedimento' | 'descricaoMaterial'
    format: (v: string) => string
    procedimento?: boolean
    multiline?: boolean
    placeholder?: string
  }) => {
    const unificado = drafts.every((d) => igual(d.imh[opts.imhKey], d.div[opts.divKey]))
    const setDiv = (d: Draft, v: string) =>
      alterarDiv(d, { [opts.divKey]: opts.format(v) } as Partial<DivMaterialLinha>)
    campos.push({
      id: opts.id,
      label: opts.label,
      secao: 'imh',
      get: (d) => d.imh[opts.imhKey],
      set: (d, v) => {
        const next = alterarImh(d, { [opts.imhKey]: opts.format(v) })
        return unificado ? setDiv(next, v) : next
      },
      erros: unificado ? [opts.id, opts.divId] : [opts.id],
      procedimento: opts.procedimento,
      multiline: opts.multiline,
      placeholder: opts.placeholder,
    })
    if (!unificado) {
      campos.push({
        id: opts.divId,
        label: `Div. Material — ${opts.divLabel}`,
        secao: 'div',
        get: (d) => d.div[opts.divKey],
        set: setDiv,
        procedimento: opts.procedimento,
        multiline: opts.multiline,
        placeholder: opts.placeholder,
      })
    }
  }

  compartilhado({
    id: 'nip',
    divId: 'nipDiv',
    label: 'NIP',
    divLabel: 'NIP',
    imhKey: 'nip',
    divKey: 'nip',
    format: formatImhNip,
  })
  campos.push(
    {
      id: 'vinculo',
      label: 'VÍNCULO',
      secao: 'imh',
      get: (d) => normalizeImhVinculo(texto(d.imh.vinculo)) || texto(d.imh.vinculo),
      set: (d, v) => {
        const vinculo = normalizeImhVinculo(v) || formatImhUppercase(v)
        return alterarImh(
          d,
          isVinculoTitular(vinculo) ? { vinculo, nipTitular: d.imh.nip } : { vinculo },
        )
      },
    },
    {
      id: 'nipTitular',
      label: 'NIP DO TITULAR',
      secao: 'imh',
      get: (d) => (isVinculoTitular(texto(d.imh.vinculo)) ? d.imh.nip : d.imh.nipTitular),
      set: (d, v) => alterarImh(d, { nipTitular: formatImhNip(v) }),
      readOnly: (d) => isVinculoTitular(texto(d.imh.vinculo)),
    },
  )
  compartilhado({
    id: 'nomeUsuario',
    divId: 'nomePaciente',
    label: 'NOME DO USUÁRIO',
    divLabel: 'Nome do paciente',
    imhKey: 'nomeUsuario',
    divKey: 'nomePaciente',
    format: formatImhUppercase,
  })
  compartilhado({
    id: 'descricao',
    divId: 'descricaoMaterial',
    label: drafts.every((d) => igual(d.imh.descricao, d.div.descricaoMaterial))
      ? 'DESCRIÇÃO DO PROCEDIMENTO/MATERIAL'
      : 'DESCRIÇÃO DO PROCEDIMENTO/MEDICAMENTO',
    divLabel: 'Descrição do material',
    imhKey: 'descricao',
    divKey: 'descricaoMaterial',
    format: formatImhUppercase,
    procedimento: true,
    multiline: true,
  })
  compartilhado({
    id: 'data',
    divId: 'dataProcedimento',
    label: 'DATA',
    divLabel: 'Data do procedimento',
    imhKey: 'data',
    divKey: 'dataProcedimento',
    format: formatImhData,
    placeholder: 'dd/mm/aa',
  })
  campos.push(
    {
      id: 'valorUnit',
      label: 'VALOR UNIT',
      secao: 'imh',
      get: (d) => d.imh.valorUnit,
      set: (d, v) => alterarImh(d, { valorUnit: formatImhMoeda(v) }),
      procedimento: true,
    },
    {
      id: 'quantidade',
      label: 'QUANTI.',
      secao: 'imh',
      get: (d) => d.imh.quantidade,
      set: (d, v) => alterarImh(d, { quantidade: formatImhQuantidade(v) }),
      procedimento: true,
    },
  )
  const totalUnificado = drafts.every((d) => igual(d.imh.valorTotal, d.div.valorTotal))
  campos.push(
    {
      id: 'valorTotal',
      label: 'VALOR TOTAL',
      secao: 'imh',
      get: (d) => d.imh.valorTotal,
      erros: totalUnificado ? ['valorTotal', 'valorTotalDiv'] : ['valorTotal'],
      procedimento: true,
      readOnly: () => true,
    },
    {
      id: 'pctIndenizar',
      label: '% A INDENIZAR',
      secao: 'imh',
      get: (d) => d.imh.pctIndenizar,
      set: (d, v) => alterarImh(d, { pctIndenizar: v }),
      readOnly: (d) => !isPctIndenizarManualPorVinculo(texto(d.imh.vinculo)),
    },
  )

  const div = (
    key:
      | 'fornecedor'
      | 'modalidadeLicitatoria'
      | 'uasg'
      | 'nupModalidade'
      | 'numeroItem'
      | 'cnpj'
      | 'mapa'
      | 'valeSala'
      | 'vigencia'
      | 'nupSigad',
    label: string,
    format: (v: string) => string = (v) => v,
  ) => {
    campos.push({
      id: key,
      label,
      secao: 'div',
      get: (d) => d.div[key],
      set: (d, v) => alterarDiv(d, { [key]: format(v) } as Partial<DivMaterialLinha>),
    })
  }
  div('fornecedor', 'Fornecedor', formatImhUppercase)
  div('modalidadeLicitatoria', 'Modalidade licitatória', formatImhUppercase)
  div('uasg', 'UASG')
  div('nupModalidade', 'NUP (modalidade)')
  div('numeroItem', 'N° do item')
  div('cnpj', 'CNPJ', (v) => formatCnpj(v) || v)
  div('mapa', 'Mapa')
  div('valeSala', 'Vale de sala')
  div('vigencia', 'Vigência')
  div('nupSigad', 'NUP SIGAD')
  if (!totalUnificado) {
    campos.push({
      id: 'valorTotalDiv',
      label: 'Div. Material — Valor Total',
      secao: 'div',
      get: (d) => d.div.valorTotal,
      procedimento: true,
      readOnly: () => true,
    })
  }
  return campos
}

function distribuir(n: number, max: number): number[] {
  if (n === 0) return []
  if (n === 1) return [max >= 6 ? 12 : 15]
  const linhas = Math.ceil(n / max)
  const larguras: number[] = []
  let restante = n
  for (let linha = 0; linha < linhas; linha++) {
    const quantidade = Math.ceil(restante / (linhas - linha))
    restante -= quantidade
    const base = Math.floor(60 / quantidade)
    for (let i = 0; i < quantidade; i++) {
      larguras.push(base + (i < 60 % quantidade ? 1 : 0))
    }
  }
  return larguras
}

function distribuirCampos(campos: Campo[], max: number): number[] {
  const inicial = distribuir(campos.length, max)
  const indice = campos.findIndex((c) => c.id === 'pctIndenizar')
  if (indice < 0 || campos[indice + 1]?.id !== 'valorTotalIndenizar') return inicial

  const linhas: number[] = []
  let soma = 0
  for (const largura of inicial) {
    if (linhas.length === 0 || soma >= 60) {
      linhas.push(0)
      soma = 0
    }
    linhas[linhas.length - 1]++
    soma += largura
  }

  let fim = 0
  for (let r = 0; r < linhas.length - 1; r++) {
    fim += linhas[r]
    if (fim !== indice + 1) continue

    if (linhas[r + 1] < max) {
      linhas[r]--
      linhas[r + 1]++
    } else {
      // Move o percentual para a linha seguinte e repassa o excedente.
      linhas[r]--
      let atual = r + 1
      linhas[atual]++
      while (atual < linhas.length && linhas[atual] > max) {
        linhas[atual]--
        atual++
        if (atual === linhas.length) linhas.push(0)
        linhas[atual]++
      }
    }
    break
  }

  return linhas.flatMap((n) => {
    const base = Math.floor(60 / n)
    return Array.from({ length: n }, (_, i) => base + (i < 60 % n ? 1 : 0))
  })
}

const GRUPOS_CAMPOS: string[][] = [
  ['nomeUsuario', 'nomePaciente', 'nip', 'nipDiv', 'vinculo', 'nipTitular'],
  [
    'clinica',
    'numeroCp',
    'data',
    'dataProcedimento',
    'valorUnit',
    'quantidade',
    'valorTotal',
    'valorTotalDiv',
    'pctIndenizar',
    'valorTotalIndenizar',
  ],
  ['fornecedor', 'cnpj', 'modalidadeLicitatoria', 'uasg', 'nupModalidade', 'numeroItem', 'nupSigad'],
  ['mapa', 'valeSala', 'vigencia'],
]
const ORDEM_CAMPOS = GRUPOS_CAMPOS.flat()

const ehCampoNome = (campo: Campo) =>
  campo.id === 'nomeUsuario' || campo.id === 'nomePaciente'

function grupoDoCampo(campo: Campo): number {
  const index = GRUPOS_CAMPOS.findIndex((grupo) => grupo.includes(campo.id))
  return index < 0 ? GRUPOS_CAMPOS.length : index
}

function distribuirComNome(campos: Campo[], max: number, anteriores: number[]): number[] {
  const n = campos.length
  if (n === 0) return []
  const peso = (campo: Campo) => (ehCampoNome(campo) ? 2 : 1)
  const melhor: { custo: number; larguras: number[] }[] = Array.from(
    { length: n + 1 },
    () => ({ custo: Infinity, larguras: [] }),
  )
  melhor[0] = { custo: 0, larguras: [] }

  for (let fim = 1; fim <= n; fim++) {
    for (let inicio = 0; inicio < fim; inicio++) {
      const linha = campos.slice(inicio, fim)
      const total = linha.reduce((soma, campo) => soma + peso(campo), 0)
      if (total > max && linha.length > 1) continue

      let custo = max >= 6 ? 10 : 18
      if (linha.length === 1 && n > 1) custo += 30
      custo +=
        (new Set(linha.map(grupoDoCampo)).size - 1) * (max >= 6 ? 5 : 3)
      if (fim < n) {
        if (grupoDoCampo(campos[fim - 1]) === grupoDoCampo(campos[fim])) custo += 2
        if (
          campos[fim - 1].id === 'pctIndenizar' &&
          campos[fim].id === 'valorTotalIndenizar'
        ) {
          custo += 1000
        }
      }

      const larguras = linha.map((campo) => Math.floor((60 * peso(campo)) / total))
      let restante = 60 - larguras.reduce((soma, largura) => soma + largura, 0)
      const ordemResto = linha
        .map((campo, i) => ({
          i,
          resto: (60 * peso(campo)) / total - larguras[i],
        }))
        .sort((a, b) => b.resto - a.resto)
      for (const { i } of ordemResto) {
        if (restante <= 0) break
        larguras[i]++
        restante--
      }

      linha.forEach((campo, i) => {
        if (!ehCampoNome(campo)) return
        const desejado = Math.min(60, anteriores[inicio + i] * 2)
        if (larguras[i] < desejado) custo += (desejado - larguras[i]) * 0.5
        const limite = Math.max(30, desejado)
        if (larguras[i] > limite && linha.length > 1) custo += larguras[i] - limite
      })

      const acumulado = melhor[inicio].custo + custo
      if (acumulado < melhor[fim].custo) {
        melhor[fim] = { custo: acumulado, larguras: [...melhor[inicio].larguras, ...larguras] }
      }
    }
  }
  return melhor[n].larguras
}

function nomesDasAbas(drafts: Draft[]): string[] {
  const usados = new Set<string>()
  return drafts.map((d) => {
    const item = texto(d.div.numeroItem).trim()
    const descricao =
      (texto(d.div.descricaoMaterial).trim() || texto(d.imh.descricao).trim() || 'Sem descrição')
        .replace(/\s+/g, ' ')
    let inicio = descricao
    if (descricao.length > 35) {
      const corte = descricao.slice(0, 35)
      const espaco = corte.lastIndexOf(' ')
      inicio = `${(espaco >= 20 ? corte.slice(0, espaco) : corte).trimEnd()}…`
    }
    const base = item ? `Item ${item} — ${inicio}` : inicio
    let nome = base
    let sufixo = 2
    while (usados.has(nome.toLocaleUpperCase('pt-BR'))) {
      nome = `${base} (${sufixo++})`
    }
    usados.add(nome.toLocaleUpperCase('pt-BR'))
    return nome
  })
}

const alterado = (a: Draft, b: Draft | undefined) =>
  !b || (!a.imhId && !a.divId) || JSON.stringify(a) !== JSON.stringify(b)

function criarMaterialDoPaciente(
  drafts: Draft[],
  ativo: number,
  comuns: Campo[],
): Draft {
  const base = drafts[ativo] ?? drafts[0]
  const novo = createEmptyParDraft(base.clinica, base.numeroCp)
  let resultado: Draft = {
    ...novo,
    imh: {
      ...novo.imh,
      data: base.imh.data,
      nip: base.imh.nip,
      nomeUsuario: base.imh.nomeUsuario,
      vinculo: base.imh.vinculo,
      nipTitular: base.imh.nipTitular,
      pctIndenizar: base.imh.pctIndenizar,
    },
    div: {
      ...novo.div,
      dataProcedimento: base.div.dataProcedimento,
      nip: base.div.nip,
      nomePaciente: base.div.nomePaciente,
    },
  }
  for (const campo of comuns) {
    if (campo.set && !campo.procedimento) {
      resultado = campo.set(resultado, campo.get(drafts[0]))
    }
  }
  if (drafts.every((d) => d.div.anexoAtaHomologacao === drafts[0].div.anexoAtaHomologacao)) {
    resultado = {
      ...resultado,
      div: { ...resultado.div, anexoAtaHomologacao: drafts[0].div.anexoAtaHomologacao },
    }
  }
  return resultado
}

interface Props {
  grupo: ImhDivMaterialGrupo
  clinicaSomenteLeitura?: boolean
  onClose: () => void
  onSave: (drafts: Draft[]) => void
}

export function ImhDivMaterialGrupoDialog({
  grupo,
  clinicaSomenteLeitura = false,
  onClose,
  onSave,
}: Props) {
  const [tentouSalvar, setTentouSalvar] = useState(false)
  const [confirmarDescarte, setConfirmarDescarte] = useState(false)

  const { comuns, individuais } = useMemo(() => {
    const campos = criarCampos(grupo.rascunhosAtuais ?? grupo.drafts, clinicaSomenteLeitura)
    const porProcedimento = (campo: Campo) =>
      Boolean(campo.procedimento) ||
      grupo.drafts.some((d) => !igual(campo.get(d), campo.get(grupo.drafts[0])))
    return {
      comuns: campos.filter((c) => !porProcedimento(c)),
      individuais: campos.filter(porProcedimento),
    }
  }, [grupo, clinicaSomenteLeitura])

  const [drafts, setDrafts] = useState<Draft[]>(() => {
    const iniciais = grupo.rascunhosAtuais ?? grupo.drafts
    return grupo.adicionarAoAbrir
      ? [...iniciais, criarMaterialDoPaciente(iniciais, grupo.inicial, comuns)]
      : iniciais
  })
  const [ativo, setAtivo] = useState(
    grupo.adicionarAoAbrir ? grupo.drafts.length : grupo.inicial,
  )

  const adicionarMaterial = () => {
    const novo = criarMaterialDoPaciente(drafts, ativo, comuns)
    setDrafts((prev) => [...prev, novo])
    setAtivo(drafts.length)
  }

  const ativoEhNovo = ativo >= grupo.drafts.length
  const descartarNovoMaterial = () => {
    if (!ativoEhNovo) return
    setDrafts((prev) => prev.filter((_, i) => i !== ativo))
    setAtivo(ativo - 1)
  }

  const erros = useMemo(
    () =>
      drafts.map((d, i) =>
        tentouSalvar && alterado(d, grupo.drafts[i]) ? camposInvalidosPar(d) : [],
      ),
    [drafts, grupo.drafts, tentouSalvar],
  )

  const solicitarFechamento = () => {
    const temAlteracoes =
      drafts.length !== grupo.drafts.length ||
      drafts.some((d, i) => JSON.stringify(d) !== JSON.stringify(grupo.drafts[i]))
    if (temAlteracoes) {
      setConfirmarDescarte(true)
      return
    }
    onClose()
  }

  const salvar = () => {
    const invalidos = drafts.map((d, i) =>
      alterado(d, grupo.drafts[i]) ? camposInvalidosPar(d) : [],
    )
    const primeiro = invalidos.findIndex((lista) => lista.length > 0)
    if (primeiro >= 0) {
      setTentouSalvar(true)
      if (invalidos[ativo].length === 0) setAtivo(primeiro)
      window.requestAnimationFrame(() => {
        document
          .querySelector('[data-campo-invalido="true"]')
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      })
      return
    }
    onSave(drafts.filter((d, i) => alterado(d, grupo.drafts[i])))
  }

  const atualizar = (campo: Campo, value: string, comum: boolean) => {
    if (!campo.set) return
    const set = campo.set
    setDrafts((prev) =>
      prev.map((d, i) => {
        if (!comum && i !== ativo) return d
        if (comum && campo.readOnly?.(d)) return d
        return set(d, value)
      }),
    )
  }

  const renderSecao = (title: string, campos: Campo[], comum: boolean) => {
    if (campos.length === 0) return null
    const originais = campos.filter((c) => !c.multiline)
    const temNome = originais.some(ehCampoNome)
    const naoMultiline = temNome
      ? [...originais].sort((a, b) => {
          const ia = ORDEM_CAMPOS.indexOf(a.id)
          const ib = ORDEM_CAMPOS.indexOf(b.id)
          return (ia < 0 ? ORDEM_CAMPOS.length : ia) - (ib < 0 ? ORDEM_CAMPOS.length : ib)
        })
      : originais
    const ordenados = [...campos.filter((c) => c.multiline), ...naoMultiline]
    const calcularLarguras = (max: number) => {
      const anteriores = distribuirCampos(originais, max)
      if (!temNome) return anteriores
      return distribuirComNome(
        naoMultiline,
        max,
        naoMultiline.map((campo) => anteriores[originais.indexOf(campo)]),
      )
    }
    const grandes = calcularLarguras(6)
    const medias = calcularLarguras(4)
    let pos = 0
    const layout = ordenados.map((c, i): readonly [number, number, number] => {
      if (c.multiline) return [i, 60, 60]
      const p = pos++
      return [i, grandes[p], medias[p]]
    })
    const larguraTabletCompleta: number[] = []
    if (temNome) {
      let coluna = 0
      ordenados.forEach((campo, i) => {
        if (
          campo.id === 'pctIndenizar' &&
          ordenados[i + 1]?.id === 'valorTotalIndenizar' &&
          coluna === 1 &&
          i > 0
        ) {
          larguraTabletCompleta.push(i - 1)
          coluna = 0
        }
        if (campo.multiline || ehCampoNome(campo)) {
          larguraTabletCompleta.push(i)
          coluna = 0
        } else {
          coluna = coluna === 0 ? 1 : 0
        }
      })
    }
    const atual = drafts[comum ? 0 : ativo]
    const errosVisiveis = comum
      ? [...new Set(erros.flat())]
      : erros[ativo]

    return (
      <PlanilhaEditSection
        title={title}
        layoutTelaInteira={layout}
        larguraTabletCompleta={larguraTabletCompleta}
      >
        {ordenados.map((campo) => {
          const invalido = (campo.erros ?? [campo.id]).some((e) =>
            errosVisiveis.some((erro) => erro === e),
          )
          const readOnly = comum
            ? drafts.every((d) => campo.readOnly?.(d) ?? !campo.set)
            : (campo.readOnly?.(atual) ?? !campo.set)
          const value = texto(campo.get(atual))
          const base = campo.multiline ? planilhaEditMultilineSx : planilhaEditFieldSx
          const select = campo.id === 'vinculo'
          return (
            <TextField
              key={campo.id}
              label={campo.label}
              value={value}
              onChange={(e) => atualizar(campo, e.target.value, comum)}
              size="small"
              fullWidth
              select={select}
              multiline={campo.multiline}
              minRows={campo.multiline ? 1 : undefined}
              maxRows={campo.multiline ? 3 : undefined}
              placeholder={campo.placeholder}
              error={invalido}
              data-campo-invalido={invalido ? 'true' : undefined}
              slotProps={{
                ...(select ? planilhaEditSelectSlotProps : {}),
                input: { readOnly },
              }}
              sx={
                invalido
                  ? [
                      base,
                      {
                        '& .MuiOutlinedInput-root': { bgcolor: 'rgba(254, 226, 226, 0.7)' },
                        '& .MuiOutlinedInput-root fieldset': {
                          borderColor: '#dc2626',
                          borderWidth: '1.5px',
                        },
                      },
                    ]
                  : base
              }
            >
              {select
                ? [
                    <MenuItem key="vazio" value="">
                      —
                    </MenuItem>,
                    ...VINCULOS.map((item) => (
                      <MenuItem key={item} value={item}>
                        {item}
                      </MenuItem>
                    )),
                  ]
                : undefined}
            </TextField>
          )
        })}
      </PlanilhaEditSection>
    )
  }

  const nomesAbas = nomesDasAbas(drafts)
  const totalIndenizar = drafts.reduce(
    (soma, d) =>
      soma +
      linhaImhValorIndenizarNumerico({
        ...d.imh,
        valorTotal: d.imh.valorTotal || d.div.valorTotal,
        pctIndenizar: texto(d.imh.pctIndenizar),
      }),
    0,
  )
  const campoIndenizacao: Campo = {
    id: 'valorTotalIndenizar',
    label: 'VALOR TOTAL A INDENIZAR',
    secao: 'imh',
    get: () => formatValorBrasileiro(totalIndenizar),
    erros: [],
    readOnly: () => true,
  }
  const comunsComIndenizacao = [...comuns]
  const indicePct = comunsComIndenizacao.findIndex((c) => c.id === 'pctIndenizar')
  comunsComIndenizacao.splice(
    indicePct >= 0 ? indicePct + 1 : comunsComIndenizacao.length,
    0,
    campoIndenizacao,
  )
  const paciente = grupo.drafts[grupo.inicial] ?? grupo.drafts[0]
  const nome = paciente.imh.nomeUsuario || paciente.div.nomePaciente
  const nip = paciente.imh.nip || paciente.div.nip

  return (
    <>
    <PlanilhaLinhaEditDialog
      open
      title="Editar materiais do paciente"
      subtitle={[nome, nip ? `NIP ${nip}` : '', `${drafts.length} materiais`]
        .filter(Boolean)
        .join(' — ')}
      badge="IMH + Div. Material"
      onClose={solicitarFechamento}
      onSave={salvar}
      saveLabel="Salvar alterações"
      telaInteira
      acoesExtras={
        <>
          <Button
            variant="outlined"
            startIcon={<AddIcon />}
            onClick={adicionarMaterial}
            sx={{ textTransform: 'none', fontWeight: 700, minHeight: 32 }}
          >
            Adicionar material
          </Button>
          {ativoEhNovo ? (
            <Button
              color="error"
              onClick={descartarNovoMaterial}
              sx={{ textTransform: 'none', fontWeight: 600, minHeight: 32 }}
            >
              Descartar novo material
            </Button>
          ) : null}
        </>
      }
    >
      <Box
        sx={{
          display: 'grid',
          gap: 1.25,
          minWidth: 0,
          '& div:has(> .MuiFormControl-root)': {
            pt: 0.75,
          },
          '@media (max-height: 700px) and (min-width: 900px)': {
            gap: 0.75,
            '& .MuiAlert-root': { py: 0 },
          },
        }}
      >
        {erros.some((lista) => lista.length > 0) ? (
          <Alert severity="error">Revise os campos em vermelho e as abas destacadas.</Alert>
        ) : null}

        {renderSecao(
          'Dados comuns — alterações aplicadas a todos os materiais',
          comunsComIndenizacao,
          true,
        )}

        <Tabs
          value={ativo}
          onChange={(_, value: number) => setAtivo(value)}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label="Materiais do paciente"
          sx={{
            width: '100%',
            borderBottom: 1,
            borderColor: 'divider',
            minHeight: 40,
            '& .MuiTabs-list, & .MuiTabs-flexContainer': { width: '100%' },
          }}
        >
          {nomesAbas.map((nomeAba, i) => {
            const d = drafts[i]
            const descricao = d.div.descricaoMaterial || d.imh.descricao || 'Sem descrição'
            return (
              <Tab
                key={`${d.imhId ?? ''}|${d.divId ?? ''}|${i}`}
                id={`procedimento-tab-${i}`}
                aria-controls="procedimento-painel"
                value={i}
                sx={{
                  flex: {
                    xs: '1 0 auto',
                    md: `${60 + Math.min(nomeAba.length, 100)} 1 0%`,
                  },
                  minHeight: 40,
                  py: 0.5,
                  px: 1,
                  textTransform: 'none',
                  fontWeight: 700,
                  maxWidth: { xs: 320, md: 'none' },
                  whiteSpace: 'normal',
                  lineHeight: 1.25,
                  color: erros[i].length > 0 ? 'error.main' : undefined,
                }}
                label={
                  <Tooltip title={descricao} describeChild>
                    <Box
                      component="span"
                      sx={{
                        display: 'block',
                        width: '100%',
                        whiteSpace: 'normal',
                        overflowWrap: 'break-word',
                      }}
                    >
                      {nomeAba}
                    </Box>
                  </Tooltip>
                }
              />
            )
          })}
        </Tabs>

        <Box
          role="tabpanel"
          id="procedimento-painel"
          aria-labelledby={`procedimento-tab-${ativo}`}
          sx={{ display: 'grid', gap: 1.25, minWidth: 0 }}
        >
          {renderSecao(
            'IMH',
            individuais.filter((c) => c.secao === 'imh'),
            false,
          )}
          {renderSecao(
            'Div. Material',
            individuais.filter((c) => c.secao === 'div'),
            false,
          )}
        </Box>
      </Box>
    </PlanilhaLinhaEditDialog>
    <ConfirmarDescartePlanilhaDialog
      open={confirmarDescarte}
      onContinuar={() => setConfirmarDescarte(false)}
      onDescartar={onClose}
    />
    </>
  )
}
