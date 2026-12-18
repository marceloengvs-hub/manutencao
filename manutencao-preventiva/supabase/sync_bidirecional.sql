-- ============================================================
-- IPElab Portal — Sincronização Bidirecional (Planilha ↔ Portal)
-- Execute este script no Supabase SQL Editor (Dashboard > SQL Editor)
-- ============================================================

-- 1. Atualiza a RPC de ingestão para suportar atualização de Status vindo da coluna "Status" da planilha
CREATE OR REPLACE FUNCTION public.ingestar_solicitacao_forms(
  p_token TEXT,
  p_registros JSONB,
  p_atualizar_status BOOLEAN DEFAULT FALSE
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
  v_atualizados INTEGER := 0;
  v_ignorados INTEGER := 0;
  v_origem_chave TEXT;
  v_novo_status TEXT;
  v_existe BOOLEAN;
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
    v_origem_chave := NULLIF(trim(COALESCE(v_item->>'origem_chave', '')), '');
    v_novo_status := NULLIF(trim(COALESCE(v_item->>'status', '')), '');

    SELECT EXISTS (
      SELECT 1 FROM public.solicitacoes_servico WHERE origem_chave = v_origem_chave
    ) INTO v_existe;

    IF v_existe THEN
      IF p_atualizar_status AND v_novo_status IS NOT NULL THEN
        UPDATE public.solicitacoes_servico
        SET status = v_novo_status,
            updated_at = now()
        WHERE origem_chave = v_origem_chave
          AND status IS DISTINCT FROM v_novo_status;

        GET DIAGNOSTICS v_row_count = ROW_COUNT;
        IF v_row_count > 0 THEN
          v_atualizados := v_atualizados + 1;
        ELSE
          v_ignorados := v_ignorados + 1;
        END IF;
      ELSE
        v_ignorados := v_ignorados + 1;
      END IF;
    ELSE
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
        v_origem_chave,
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
        COALESCE(v_novo_status, 'nova')
      )
      ON CONFLICT (origem_chave) DO NOTHING;

      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      IF v_row_count > 0 THEN
        v_inseridos := v_inseridos + 1;
      ELSE
        v_ignorados := v_ignorados + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'inseridos', v_inseridos,
    'atualizados', v_atualizados,
    'ignorados', v_ignorados
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ingestar_solicitacao_forms(TEXT, JSONB, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ingestar_solicitacao_forms(TEXT, JSONB, BOOLEAN) TO anon, authenticated;

-- 2. Nova RPC para exportar Status + Orçamento mais recente do Portal → Google Sheets
CREATE OR REPLACE FUNCTION public.exportar_resumo_orcamentos_forms(
  p_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expected_token TEXT;
  v_result JSONB;
BEGIN
  SELECT webhook_token INTO v_expected_token
  FROM public.parametros_orcamento
  WHERE id = 1;

  IF v_expected_token IS NULL OR p_token IS NULL OR p_token <> v_expected_token THEN
    RAISE EXCEPTION 'Token de integração inválido' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'origem_chave', s.origem_chave,
        'status', s.status,
        'numero_orcamento', o.numero_orcamento,
        'valor_final', o.valor_final,
        'data_previsao_entrega', o.data_previsao_entrega,
        'updated_at', GREATEST(s.updated_at, COALESCE(o.updated_at, s.updated_at))
      )
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.solicitacoes_servico s
  LEFT JOIN LATERAL (
    SELECT
      orc.numero_orcamento,
      orc.valor_final,
      orc.data_previsao_entrega,
      orc.updated_at
    FROM public.orcamentos orc
    WHERE orc.solicitacao_id = s.id
    ORDER BY orc.created_at DESC
    LIMIT 1
  ) o ON TRUE
  WHERE s.origem_chave IS NOT NULL;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.exportar_resumo_orcamentos_forms(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.exportar_resumo_orcamentos_forms(TEXT) TO anon, authenticated;
