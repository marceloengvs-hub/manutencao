-- ============================================================
-- IPElab Portal — Sincronização com "planilha de controle de serviço" (Aba 2026)
-- Execute este script no Supabase SQL Editor (Dashboard > SQL Editor)
-- ============================================================

-- 1. RPC Controle → Portal: cruza com solicitações do Google Forms (ou cria se presencial/avulso),
--    atualiza o Status real e importa metragem, tempo e valor histórico como orçamento.
CREATE OR REPLACE FUNCTION public.sincronizar_controle_servico(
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
  v_sol_id UUID;
  v_orc_id UUID;
  v_status_sol TEXT;
  v_status_orc TEXT;
  v_link TEXT;
  v_email TEXT;
  v_projeto TEXT;
  v_controle_chave TEXT;
  v_valor NUMERIC;
  v_metros NUMERIC;
  v_tempo_horas NUMERIC;
  v_h INTEGER;
  v_m INTEGER;
  v_itens_count INTEGER;
  v_sol_atualizadas INTEGER := 0;
  v_sol_criadas INTEGER := 0;
  v_orcs_criados INTEGER := 0;
  v_orcs_atualizados INTEGER := 0;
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
    v_controle_chave := NULLIF(trim(COALESCE(v_item->>'controle_chave', '')), '');
    v_link := NULLIF(trim(COALESCE(v_item->>'link_arquivos', '')), '');
    v_email := lower(trim(COALESCE(v_item->>'email', '')));
    v_projeto := trim(COALESCE(v_item->>'nome_projeto', ''));
    v_status_sol := COALESCE(NULLIF(trim(v_item->>'status'), ''), 'nova');
    v_valor := COALESCE((v_item->>'valor_servico')::numeric, 0);
    v_metros := COALESCE((v_item->>'metragem_m')::numeric, 0);
    v_tempo_horas := COALESCE((v_item->>'tempo_horas_decimal')::numeric, 0);
    v_h := FLOOR(v_tempo_horas)::integer;
    v_m := ROUND((v_tempo_horas - FLOOR(v_tempo_horas)) * 60)::integer;
    IF v_m = 60 THEN
      v_h := v_h + 1;
      v_m := 0;
    END IF;

    v_status_orc := CASE v_status_sol
      WHEN 'concluido' THEN 'concluido'
      WHEN 'aprovado' THEN 'aprovado'
      WHEN 'em_producao' THEN 'aprovado'
      WHEN 'aguardando_aprovacao' THEN 'enviado'
      WHEN 'cancelado' THEN 'recusado'
      ELSE 'rascunho'
    END;

    -- 1) Tenta localizar a solicitação correspondente (1º pela chave de controle, 2º pelo link do Drive, 3º por e-mail + nome do projeto)
    v_sol_id := NULL;

    IF v_controle_chave IS NOT NULL THEN
      SELECT id INTO v_sol_id
      FROM public.solicitacoes_servico
      WHERE origem_chave = v_controle_chave
      LIMIT 1;
    END IF;

    IF v_sol_id IS NULL AND v_link IS NOT NULL AND v_link LIKE 'http%' THEN
      SELECT id INTO v_sol_id
      FROM public.solicitacoes_servico
      WHERE trim(link_arquivos) = v_link
      ORDER BY data_solicitacao DESC
      LIMIT 1;
    END IF;

    IF v_sol_id IS NULL AND v_email <> '' AND v_projeto <> '' THEN
      SELECT id INTO v_sol_id
      FROM public.solicitacoes_servico
      WHERE lower(trim(email)) = v_email
        AND (
          lower(trim(nome_projeto)) = lower(v_projeto)
          OR lower(trim(nome_projeto)) LIKE '%' || left(lower(v_projeto), 25) || '%'
          OR lower(v_projeto) LIKE '%' || left(lower(trim(nome_projeto)), 25) || '%'
        )
      ORDER BY data_solicitacao DESC
      LIMIT 1;
    END IF;

    IF v_sol_id IS NOT NULL THEN
      UPDATE public.solicitacoes_servico
      SET status = v_status_sol,
          material_solicitado = COALESCE(
            NULLIF(trim(v_item->>'material'), ''),
            material_solicitado
          ),
          tecnico_responsavel = COALESCE(
            NULLIF(trim(v_item->>'tecnico_responsavel'), ''),
            tecnico_responsavel
          ),
          observacoes_internas = COALESCE(
            NULLIF(trim(v_item->>'obs_resumo'), ''),
            observacoes_internas
          ),
          updated_at = now()
      WHERE id = v_sol_id;
      v_sol_atualizadas := v_sol_atualizadas + 1;
    ELSE
      -- Não veio do Google Forms (ex: presencial/WhatsApp/2026 direto no controle) → cria registro
      INSERT INTO public.solicitacoes_servico (
        origem_chave,
        tipo_servico,
        data_solicitacao,
        email,
        nome_projeto,
        autor,
        unidade,
        vinculo_pesquisa,
        material_solicitado,
        link_arquivos,
        quantidade_pecas,
        status,
        tecnico_responsavel,
        observacoes_internas
      )
      VALUES (
        v_controle_chave,
        'impressao_3d',
        COALESCE((v_item->>'data_inicio')::timestamptz, now()),
        COALESCE(NULLIF(v_email, ''), ''),
        COALESCE(NULLIF(v_projeto, ''), 'Impressão 3D'),
        COALESCE(NULLIF(trim(v_item->>'cliente'), ''), 'Não informado'),
        'IPElab - Controle de Serviços',
        COALESCE((v_item->>'eh_pesquisa')::boolean, FALSE),
        NULLIF(trim(v_item->>'material'), ''),
        v_link,
        NULLIF(trim(v_item->>'quantidade_pecas'), ''),
        v_status_sol,
        NULLIF(trim(v_item->>'tecnico_responsavel'), ''),
        NULLIF(trim(v_item->>'obs_resumo'), '')
      )
      RETURNING id INTO v_sol_id;
      v_sol_criadas := v_sol_criadas + 1;
    END IF;

    -- 2) Se tiver valor, metragem ou tempo na planilha de controle, garante o orçamento vinculado no Portal
    IF v_valor > 0 OR v_metros > 0 OR v_tempo_horas > 0 THEN
      SELECT id INTO v_orc_id
      FROM public.orcamentos
      WHERE solicitacao_id = v_sol_id
      ORDER BY created_at DESC
      LIMIT 1;

      IF v_orc_id IS NULL THEN
        INSERT INTO public.orcamentos (
          tipo_processo,
          solicitacao_id,
          solicitante_nome,
          solicitante_email,
          origem,
          nome_projeto,
          link_arquivos,
          data_solicitacao,
          aplicar_subsidio_pesquisa,
          tempo_total_horas,
          valor_producao,
          valor_venda,
          valor_desconto,
          valor_final,
          status,
          tecnico_responsavel,
          observacoes
        )
        VALUES (
          'fdm',
          v_sol_id,
          COALESCE(NULLIF(trim(v_item->>'cliente'), ''), 'Não informado'),
          NULLIF(v_email, ''),
          'formulario',
          COALESCE(NULLIF(v_projeto, ''), 'Impressão 3D'),
          v_link,
          COALESCE((v_item->>'data_inicio')::date, CURRENT_DATE),
          COALESCE((v_item->>'eh_pesquisa')::boolean, FALSE),
          v_tempo_horas,
          CASE WHEN COALESCE((v_item->>'eh_pesquisa')::boolean, FALSE) THEN v_valor ELSE ROUND(v_valor / 2, 2) END,
          CASE WHEN COALESCE((v_item->>'eh_pesquisa')::boolean, FALSE) THEN v_valor * 2 ELSE v_valor END,
          CASE WHEN COALESCE((v_item->>'eh_pesquisa')::boolean, FALSE) THEN v_valor ELSE 0 END,
          v_valor,
          v_status_orc,
          NULLIF(trim(v_item->>'tecnico_responsavel'), ''),
          NULLIF(trim(v_item->>'obs_resumo'), '')
        )
        RETURNING id INTO v_orc_id;

        INSERT INTO public.orcamento_itens (
          orcamento_id,
          nome_peca,
          impressora_nome,
          potencia_watts,
          material_nome,
          comprimento_mm,
          tempo_horas,
          tempo_minutos,
          quantidade,
          multiplicar_por_qtd,
          peso_estimado_g,
          custo_material,
          custo_energia,
          custo_manutencao,
          custo_falhas,
          custo_payback,
          ordem
        )
        VALUES (
          v_orc_id,
          COALESCE(NULLIF(v_projeto, ''), 'Peça 01'),
          COALESCE(NULLIF(trim(v_item->>'maquina'), ''), 'Impressora 3D FDM'),
          220,
          COALESCE(NULLIF(trim(v_item->>'material'), ''), 'Filamento'),
          ROUND(v_metros * 1000, 2),
          v_h,
          v_m,
          1,
          FALSE,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        );

        v_orcs_criados := v_orcs_criados + 1;
      ELSE
        UPDATE public.orcamentos
        SET status = v_status_orc,
            tecnico_responsavel = COALESCE(NULLIF(trim(v_item->>'tecnico_responsavel'), ''), tecnico_responsavel),
            valor_final = CASE WHEN v_valor > 0 THEN v_valor ELSE valor_final END,
            valor_venda = CASE
              WHEN v_valor > 0 AND COALESCE(valor_venda, 0) = 0
                THEN CASE WHEN aplicar_subsidio_pesquisa THEN v_valor * 2 ELSE v_valor END
              ELSE valor_venda
            END,
            valor_desconto = CASE
              WHEN v_valor > 0 AND COALESCE(valor_venda, 0) = 0 AND aplicar_subsidio_pesquisa
                THEN v_valor
              ELSE valor_desconto
            END,
            tempo_total_horas = CASE WHEN v_tempo_horas > 0 THEN v_tempo_horas ELSE tempo_total_horas END,
            updated_at = now()
        WHERE id = v_orc_id;

        -- Atualiza (ou cria) o item único de orçamentos importados da planilha
        -- preservando orçamentos multi-peças criados manualmente na calculadora do Portal
        SELECT COUNT(*) INTO v_itens_count
        FROM public.orcamento_itens
        WHERE orcamento_id = v_orc_id;

        IF v_itens_count = 0 THEN
          INSERT INTO public.orcamento_itens (
            orcamento_id,
            nome_peca,
            impressora_nome,
            potencia_watts,
            material_nome,
            comprimento_mm,
            tempo_horas,
            tempo_minutos,
            quantidade,
            multiplicar_por_qtd,
            peso_estimado_g,
            custo_material,
            custo_energia,
            custo_manutencao,
            custo_falhas,
            custo_payback,
            ordem
          )
          VALUES (
            v_orc_id,
            COALESCE(NULLIF(v_projeto, ''), 'Peça 01'),
            COALESCE(NULLIF(trim(v_item->>'maquina'), ''), 'Impressora 3D FDM'),
            220,
            COALESCE(NULLIF(trim(v_item->>'material'), ''), 'Filamento'),
            ROUND(v_metros * 1000, 2),
            v_h,
            v_m,
            1,
            FALSE,
            0,
            0,
            0,
            0,
            0,
            0,
            0
          );
        ELSIF v_itens_count = 1 THEN
          UPDATE public.orcamento_itens
          SET material_nome = CASE
                WHEN NULLIF(trim(COALESCE(v_item->>'material', '')), '') IS NOT NULL
                  AND upper(trim(v_item->>'material')) NOT IN ('NA', 'N.A', 'N.A.', '-')
                THEN trim(v_item->>'material')
                ELSE material_nome
              END,
              material_id = CASE
                WHEN NULLIF(trim(COALESCE(v_item->>'material', '')), '') IS NOT NULL
                  AND upper(trim(v_item->>'material')) NOT IN ('NA', 'N.A', 'N.A.', '-')
                  AND lower(trim(v_item->>'material')) IS DISTINCT FROM lower(trim(material_nome))
                THEN NULL
                ELSE material_id
              END,
              impressora_nome = CASE
                WHEN NULLIF(trim(COALESCE(v_item->>'maquina', '')), '') IS NOT NULL
                  AND upper(trim(v_item->>'maquina')) NOT IN ('NA', 'N.A', 'N.A.', '-')
                THEN trim(v_item->>'maquina')
                ELSE impressora_nome
              END,
              equipamento_id = CASE
                WHEN NULLIF(trim(COALESCE(v_item->>'maquina', '')), '') IS NOT NULL
                  AND upper(trim(v_item->>'maquina')) NOT IN ('NA', 'N.A', 'N.A.', '-')
                  AND lower(trim(v_item->>'maquina')) IS DISTINCT FROM lower(trim(impressora_nome))
                THEN NULL
                ELSE equipamento_id
              END,
              comprimento_mm = CASE WHEN v_metros > 0 THEN ROUND(v_metros * 1000, 2) ELSE comprimento_mm END,
              tempo_horas = CASE WHEN v_tempo_horas > 0 THEN v_h ELSE tempo_horas END,
              tempo_minutos = CASE WHEN v_tempo_horas > 0 THEN v_m ELSE tempo_minutos END
          WHERE orcamento_id = v_orc_id;
        END IF;

        v_orcs_atualizados := v_orcs_atualizados + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'solicitacoes_atualizadas', v_sol_atualizadas,
    'solicitacoes_criadas', v_sol_criadas,
    'orcamentos_criados', v_orcs_criados,
    'orcamentos_atualizados', v_orcs_atualizados
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sincronizar_controle_servico(TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sincronizar_controle_servico(TEXT, JSONB) TO anon, authenticated;

-- 2. RPC Portal → Controle: exporta todos os orçamentos FDM do Portal para atualizar/adicionar na aba "2026"
CREATE OR REPLACE FUNCTION public.exportar_orcamentos_para_controle(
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
        'numero_orcamento', o.numero_orcamento,
        'nome_projeto', o.nome_projeto,
        'solicitante_nome', o.solicitante_nome,
        'solicitante_email', o.solicitante_email,
        'link_arquivos', o.link_arquivos,
        'eh_pesquisa', o.aplicar_subsidio_pesquisa,
        'status_orcamento', o.status,
        'status_solicitacao', COALESCE(s.status, CASE o.status
          WHEN 'concluido' THEN 'concluido'
          WHEN 'aprovado' THEN 'aprovado'
          WHEN 'enviado' THEN 'aguardando_aprovacao'
          WHEN 'recusado' THEN 'cancelado'
          ELSE 'em_orcamento'
        END),
        'data_solicitacao', o.data_solicitacao,
        'data_previsao_entrega', o.data_previsao_entrega,
        'tempo_total_horas', o.tempo_total_horas,
        'valor_final', o.valor_final,
        'tecnico_responsavel', COALESCE(o.tecnico_responsavel, s.tecnico_responsavel),
        'observacoes', o.observacoes,
        'metragem_total_m', COALESCE((
          SELECT ROUND(SUM(i.comprimento_mm) / 1000.0, 2)
          FROM public.orcamento_itens i
          WHERE i.orcamento_id = o.id
        ), 0),
        'material_resumo', COALESCE(
          NULLIF(trim(s.material_solicitado), ''),
          (
            SELECT string_agg(DISTINCT i.material_nome, ', ')
            FROM public.orcamento_itens i
            WHERE i.orcamento_id = o.id
          ),
          ''
        ),
        'maquina_resumo', COALESCE((
          SELECT string_agg(DISTINCT i.impressora_nome, ', ')
          FROM public.orcamento_itens i
          WHERE i.orcamento_id = o.id
        ), ''),
        'qtd_pecas_total', COALESCE((
          SELECT SUM(i.quantidade)
          FROM public.orcamento_itens i
          WHERE i.orcamento_id = o.id
        ), 1)
      )
      ORDER BY o.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.orcamentos o
  LEFT JOIN public.solicitacoes_servico s ON s.id = o.solicitacao_id
  WHERE o.tipo_processo = 'fdm';

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.exportar_orcamentos_para_controle(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.exportar_orcamentos_para_controle(TEXT) TO anon, authenticated;
