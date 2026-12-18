-- ============================================================
-- IPElab Portal — Módulo de Orçamentos 3D & Solicitações de Serviço
-- Execute este script no Supabase SQL Editor (Dashboard > SQL Editor)
-- ============================================================

-- 0. Adicionar potência nominal (Watts) opcional na tabela equipamentos
ALTER TABLE public.equipamentos
  ADD COLUMN IF NOT EXISTS potencia_watts NUMERIC(8, 2);

COMMENT ON COLUMN public.equipamentos.potencia_watts IS
  'Potência elétrica nominal ou média de consumo da máquina em Watts (usada no cálculo de energia de orçamentos).';

-- 1. Tabela de Materiais de Impressão (FDM hoje + preparada para Resina no futuro)
CREATE TABLE IF NOT EXISTS public.materiais_impressao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL UNIQUE,
  tipo_processo TEXT NOT NULL DEFAULT 'fdm' CHECK (tipo_processo IN ('fdm', 'resina')),
  unidade_preco TEXT NOT NULL DEFAULT 'kg' CHECK (unidade_preco IN ('kg', 'litro')),
  valor_unitario NUMERIC(10, 2) NOT NULL DEFAULT 0, -- R$/kg (FDM) ou R$/litro (Resina)
  densidade_g_cm3 NUMERIC(6, 3) NOT NULL DEFAULT 1.24,
  diametro_mm NUMERIC(5, 2) NOT NULL DEFAULT 1.75,
  eh_material_cliente BOOLEAN NOT NULL DEFAULT FALSE,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.materiais_impressao ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users full access to materiais_impressao" ON public.materiais_impressao;
CREATE POLICY "Authenticated users full access to materiais_impressao"
  ON public.materiais_impressao FOR ALL
  USING (auth.role() = 'authenticated');

-- Seed dos 18 materiais da planilha "Custos de Materias" (HIPS SOLÚVEL com densidade 1.04 g/cm³)
INSERT INTO public.materiais_impressao (nome, tipo_processo, unidade_preco, valor_unitario, densidade_g_cm3, diametro_mm, eh_material_cliente) VALUES
  ('ABS k1',              'fdm', 'kg', 110.00, 1.04, 1.75, FALSE),
  ('ABS BÁSICO',          'fdm', 'kg', 110.00, 1.04, 1.75, FALSE),
  ('ABS Premium +',       'fdm', 'kg', 130.00, 1.04, 1.75, FALSE),
  ('PLA ALTO',            'fdm', 'kg', 130.00, 1.24, 1.75, FALSE),
  ('PLA k1',              'fdm', 'kg', 120.00, 1.24, 1.75, FALSE),
  ('PLA BÁSICO',          'fdm', 'kg', 110.00, 1.24, 1.75, FALSE),
  ('TRITAN HT',           'fdm', 'kg', 180.00, 1.27, 1.75, FALSE),
  ('PETG XT',             'fdm', 'kg', 125.00, 1.27, 1.75, FALSE),
  ('FLEXÍVEL',            'fdm', 'kg', 130.00, 1.26, 1.75, FALSE),
  ('PLA BÁSICO ECO',      'fdm', 'kg', 100.00, 1.24, 1.75, FALSE),
  ('ABS ECO',             'fdm', 'kg',  70.00, 1.04, 1.75, FALSE),
  ('PETG ECO',            'fdm', 'kg',  90.00, 1.27, 1.75, FALSE),
  ('PLA EASYFILL ECO',    'fdm', 'kg', 100.00, 1.24, 1.75, FALSE),
  ('HIPS SOLÚVEL',        'fdm', 'kg', 110.00, 1.04, 1.75, FALSE),
  ('ASA WP',              'fdm', 'kg', 140.00, 1.07, 1.75, FALSE),
  ('FRP 193',             'fdm', 'kg', 120.00, 1.19, 1.75, FALSE),
  ('CONDUTIVO',           'fdm', 'kg', 280.00, 1.08, 1.75, FALSE),
  ('Sem filamento (cliente fornece)', 'fdm', 'kg', 0.00, 0.00, 0.00, TRUE)
ON CONFLICT (nome) DO NOTHING;

-- 2. Tabela de Parâmetros Globais de Orçamento (linha única)
CREATE TABLE IF NOT EXISTS public.parametros_orcamento (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  valor_maquina_padrao NUMERIC(10, 2) NOT NULL DEFAULT 6000.00,
  preco_kwh NUMERIC(8, 5) NOT NULL DEFAULT 0.95400,
  consumo_watts_padrao NUMERIC(8, 2) NOT NULL DEFAULT 220.00,
  vida_util_anos NUMERIC(6, 2) NOT NULL DEFAULT 1.00,
  taxa_falhas NUMERIC(6, 4) NOT NULL DEFAULT 0.1000,
  taxa_manutencao NUMERIC(6, 4) NOT NULL DEFAULT 0.1000,
  taxa_acabamento NUMERIC(6, 4) NOT NULL DEFAULT 0.0000,
  taxa_servico_tecnico NUMERIC(6, 4) NOT NULL DEFAULT 0.0000,
  custo_diaria_admin NUMERIC(10, 2) NOT NULL DEFAULT 3.00,
  payback_meses NUMERIC(6, 2) NOT NULL DEFAULT 12.00,
  payback_horas_dia NUMERIC(6, 2) NOT NULL DEFAULT 8.00,
  payback_dias_mes NUMERIC(6, 2) NOT NULL DEFAULT 20.00,
  margem_lucro NUMERIC(6, 4) NOT NULL DEFAULT 1.0000,        -- 1.00 = 100%
  desconto_pesquisa NUMERIC(6, 4) NOT NULL DEFAULT 0.5000,   -- 0.50 = 50% sobre valor total
  webhook_token TEXT NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.parametros_orcamento ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users full access to parametros_orcamento" ON public.parametros_orcamento;
CREATE POLICY "Authenticated users full access to parametros_orcamento"
  ON public.parametros_orcamento FOR ALL
  USING (auth.role() = 'authenticated');

INSERT INTO public.parametros_orcamento (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 3. Tabela de Solicitações de Serviço (vinda do Google Forms / site ipelab.ufg.br)
CREATE TABLE IF NOT EXISTS public.solicitacoes_servico (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  origem_chave TEXT UNIQUE, -- chave determinística para evitar duplicatas na carga histórica e no webhook
  tipo_servico TEXT NOT NULL DEFAULT 'impressao_3d'
    CHECK (tipo_servico IN ('impressao_3d', 'corte_laser', 'pci', 'fresagem', 'escaneamento', 'outros')),
  data_solicitacao TIMESTAMPTZ NOT NULL DEFAULT now(),
  email TEXT NOT NULL DEFAULT '',
  nome_projeto TEXT NOT NULL DEFAULT '',
  autor TEXT NOT NULL DEFAULT '',
  tipo_documento TEXT, -- CPF ou CNPJ
  documento TEXT,
  nome_empresa TEXT,
  unidade TEXT NOT NULL DEFAULT '',
  vinculo_instituicao TEXT, -- UFG, Comunidade Externa, etc.
  vinculo_ufg TEXT, -- Aluno de Graduação, Professor, Técnico, etc.
  unidade_academica TEXT,
  vinculo_pesquisa BOOLEAN NOT NULL DEFAULT FALSE,
  orientador TEXT,
  laboratorio_vinculado TEXT,
  codigo_pesquisa TEXT,
  declaracao_pesquisa BOOLEAN NOT NULL DEFAULT FALSE,
  cidade TEXT,
  tipo_organizacao TEXT,
  descricao TEXT,
  material_solicitado TEXT,
  cliente_fornece_material BOOLEAN NOT NULL DEFAULT FALSE,
  link_arquivos TEXT,
  dimensoes_consideracoes TEXT,
  quantidade_pecas TEXT,
  licenca TEXT,
  autoriza_divulgacao TEXT,
  status TEXT NOT NULL DEFAULT 'nova'
    CHECK (status IN ('nova', 'em_orcamento', 'aguardando_aprovacao', 'aprovado', 'em_producao', 'concluido', 'cancelado')),
  tecnico_responsavel TEXT,
  observacoes_internas TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_solicitacoes_status ON public.solicitacoes_servico(status);
CREATE INDEX IF NOT EXISTS idx_solicitacoes_data ON public.solicitacoes_servico(data_solicitacao DESC);
CREATE INDEX IF NOT EXISTS idx_solicitacoes_unidade ON public.solicitacoes_servico(unidade);

ALTER TABLE public.solicitacoes_servico ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users full access to solicitacoes_servico" ON public.solicitacoes_servico;
CREATE POLICY "Authenticated users full access to solicitacoes_servico"
  ON public.solicitacoes_servico FOR ALL
  USING (auth.role() = 'authenticated');

-- 4. Tabela de Orçamentos
CREATE SEQUENCE IF NOT EXISTS public.orcamentos_seq START 1;

CREATE TABLE IF NOT EXISTS public.orcamentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_orcamento TEXT NOT NULL UNIQUE DEFAULT (
    'ORC-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.orcamentos_seq')::text, 4, '0')
  ),
  tipo_processo TEXT NOT NULL DEFAULT 'fdm' CHECK (tipo_processo IN ('fdm', 'resina')),
  solicitacao_id UUID REFERENCES public.solicitacoes_servico(id) ON DELETE SET NULL,
  projeto_id UUID REFERENCES public.projetos(id) ON DELETE SET NULL,
  solicitante_nome TEXT NOT NULL DEFAULT '',
  solicitante_email TEXT,
  solicitante_telefone TEXT,
  solicitante_documento TEXT,
  origem TEXT NOT NULL DEFAULT 'presencial'
    CHECK (origem IN ('formulario', 'presencial', 'whatsapp', 'email', 'outro')),
  nome_projeto TEXT NOT NULL DEFAULT '',
  unidade TEXT,
  link_arquivos TEXT,
  data_solicitacao DATE NOT NULL DEFAULT CURRENT_DATE,
  data_previsao_entrega DATE,
  aplicar_subsidio_pesquisa BOOLEAN NOT NULL DEFAULT FALSE,
  percentual_subsidio NUMERIC(6, 4) NOT NULL DEFAULT 0.5000,
  custo_modelagem NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  custos_extras NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  usar_potencia_global BOOLEAN NOT NULL DEFAULT FALSE,
  parametros_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  peso_total_g NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  tempo_total_horas NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  valor_producao NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  valor_venda NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  valor_desconto NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  valor_final NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'rascunho'
    CHECK (status IN ('rascunho', 'enviado', 'aprovado', 'recusado', 'concluido')),
  tecnico_responsavel TEXT,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_orcamentos_solicitacao ON public.orcamentos(solicitacao_id);
CREATE INDEX IF NOT EXISTS idx_orcamentos_created ON public.orcamentos(created_at DESC);

ALTER TABLE public.orcamentos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users full access to orcamentos" ON public.orcamentos;
CREATE POLICY "Authenticated users full access to orcamentos"
  ON public.orcamentos FOR ALL
  USING (auth.role() = 'authenticated');

-- 5. Itens / Peças de cada Orçamento
CREATE TABLE IF NOT EXISTS public.orcamento_itens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  orcamento_id UUID NOT NULL REFERENCES public.orcamentos(id) ON DELETE CASCADE,
  nome_peca TEXT NOT NULL DEFAULT 'Peça 01',
  equipamento_id UUID REFERENCES public.equipamentos(id) ON DELETE SET NULL,
  impressora_nome TEXT NOT NULL DEFAULT '',
  potencia_watts NUMERIC(8, 2) NOT NULL DEFAULT 220.00,
  material_id UUID REFERENCES public.materiais_impressao(id) ON DELETE SET NULL,
  material_nome TEXT NOT NULL DEFAULT '',
  cliente_fornece_material BOOLEAN NOT NULL DEFAULT FALSE,
  comprimento_mm NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  volume_ml NUMERIC(10, 2), -- reservado para futuras impressões em resina
  tempo_horas INTEGER NOT NULL DEFAULT 0,
  tempo_minutos INTEGER NOT NULL DEFAULT 0,
  preenchimento_pct INTEGER,
  quantidade INTEGER NOT NULL DEFAULT 1,
  multiplicar_por_qtd BOOLEAN NOT NULL DEFAULT FALSE,
  peso_estimado_g NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  custo_material NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  custo_energia NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  custo_manutencao NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  custo_falhas NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  custo_payback NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  ordem INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_orcamento_itens_orcamento ON public.orcamento_itens(orcamento_id);

ALTER TABLE public.orcamento_itens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users full access to orcamento_itens" ON public.orcamento_itens;
CREATE POLICY "Authenticated users full access to orcamento_itens"
  ON public.orcamento_itens FOR ALL
  USING (auth.role() = 'authenticated');

-- 6. RPC Segura para Ingestão do Google Forms (suporta 1 item ou lote histórico)
CREATE OR REPLACE FUNCTION public.ingestar_solicitacao_forms(
  p_token TEXT,
  p_registros JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expected_token TEXT;
  v_item JSONB;
  v_arr JSONB;
  v_inseridos INTEGER := 0;
  v_ignorados INTEGER := 0;
  v_row_count INTEGER := 0;
BEGIN
  SELECT webhook_token INTO v_expected_token
  FROM public.parametros_orcamento
  WHERE id = 1;

  IF v_expected_token IS NULL OR p_token IS NULL OR p_token <> v_expected_token THEN
    RAISE EXCEPTION 'Token de integração inválido' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_registros) = 'array' THEN
    v_arr := p_registros;
  ELSE
    v_arr := jsonb_build_array(p_registros);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_arr)
  LOOP
    INSERT INTO public.solicitacoes_servico (
      origem_chave,
      tipo_servico,
      data_solicitacao,
      email,
      nome_projeto,
      autor,
      tipo_documento,
      documento,
      nome_empresa,
      unidade,
      vinculo_instituicao,
      vinculo_ufg,
      unidade_academica,
      vinculo_pesquisa,
      orientador,
      laboratorio_vinculado,
      codigo_pesquisa,
      declaracao_pesquisa,
      cidade,
      tipo_organizacao,
      descricao,
      material_solicitado,
      cliente_fornece_material,
      link_arquivos,
      dimensoes_consideracoes,
      quantidade_pecas,
      licenca,
      autoriza_divulgacao,
      status
    )
    VALUES (
      NULLIF(trim(COALESCE(v_item->>'origem_chave', '')), ''),
      COALESCE(NULLIF(trim(v_item->>'tipo_servico'), ''), 'impressao_3d'),
      COALESCE((v_item->>'data_solicitacao')::timestamptz, now()),
      COALESCE(v_item->>'email', ''),
      COALESCE(v_item->>'nome_projeto', ''),
      COALESCE(v_item->>'autor', ''),
      v_item->>'tipo_documento',
      v_item->>'documento',
      v_item->>'nome_empresa',
      COALESCE(v_item->>'unidade', ''),
      v_item->>'vinculo_instituicao',
      v_item->>'vinculo_ufg',
      v_item->>'unidade_academica',
      COALESCE((v_item->>'vinculo_pesquisa')::boolean, FALSE),
      v_item->>'orientador',
      v_item->>'laboratorio_vinculado',
      v_item->>'codigo_pesquisa',
      COALESCE((v_item->>'declaracao_pesquisa')::boolean, FALSE),
      v_item->>'cidade',
      v_item->>'tipo_organizacao',
      v_item->>'descricao',
      v_item->>'material_solicitado',
      COALESCE((v_item->>'cliente_fornece_material')::boolean, FALSE),
      v_item->>'link_arquivos',
      v_item->>'dimensoes_consideracoes',
      v_item->>'quantidade_pecas',
      v_item->>'licenca',
      v_item->>'autoriza_divulgacao',
      COALESCE(NULLIF(trim(v_item->>'status'), ''), 'nova')
    )
    ON CONFLICT (origem_chave) DO NOTHING;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    IF v_row_count > 0 THEN
      v_inseridos := v_inseridos + 1;
    ELSE
      v_ignorados := v_ignorados + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'inseridos', v_inseridos,
    'ignorados', v_ignorados
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ingestar_solicitacao_forms(TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ingestar_solicitacao_forms(TEXT, JSONB) TO anon, authenticated;
