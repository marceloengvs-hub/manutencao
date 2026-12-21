# Contexto Técnico & Handoff — Portal IPElab (Módulo Orçamentos 3D + Cloudflare R2)

> **Para continuar em outra máquina:** clone/atualize `https://github.com/marceloengvs-hub/manutencao.git`, rode `npm install` em `manutencao-preventiva/`, configure `.env.local` (baseado em `.env.example`) e peça ao agente para ler este arquivo antes de continuar.

---

## 1. Visão Geral da Infraestrutura Atual (Em Produção)

- **Frontend (Portal):** React 18 + TypeScript + Vite + Tailwind CSS v4 + React Query + jsPDF (`manutencao-preventiva/`).
  - **Produção (Vercel):** `https://manutencao-five.vercel.app` (Root Directory configurado na Vercel como `manutencao-preventiva`).
- **Banco de Dados & Auth:** Supabase (`https://liyvnkjstmdvawyutqvg.supabase.co`).
  - **Login Google sem expor `supabase.co`:** implementado via **Google Identity Services (GIS)** + `supabase.auth.signInWithIdToken` com `nonce` SHA-256 em `index.html`, `src/contexts/AuthContext.tsx` e `src/pages/Login.tsx`.
  - **App no Google Cloud Console:** `Portal IPElab` (Client ID em `VITE_GOOGLE_CLIENT_ID`).
  - **E-mails autorizados (`ALLOWED_EMAILS`):** equipe do laboratório + conta institucional `ipelab.suporte@gmail.com`.
- **Storage de Mídia (Cloudflare R2 + Worker):**
  - Conta Cloudflare institucional: `ipelab.suporte@gmail.com`.
  - Bucket R2: `ipelab-media` (10 GB gratuitos + egress ilimitado gratuito).
  - Worker publicado: `https://ipelab-media.ipelab-media-worker.workers.dev` (código em `cloudflare-media-worker/`).
  - `src/hooks/useStorage.ts` envia todos os novos uploads (já comprimidos no navegador via `ImageUpload.tsx` + `imageCompressor.ts` em `max 1600×1600`, `quality: 0.82`) para o Worker R2 com validação do JWT do Supabase. Fotos antigas já salvas no Supabase Storage continuam funcionando normalmente.

---

## 2. Módulo de Orçamentos 3D FDM (`src/pages/Orcamentos.tsx`)

### Regras de Cálculo Oficiais (`src/utils/orcamento3d.ts`)
Fiel à planilha original `Custos 3D -filamento 2025.xlsx` (aba `Custos (2)`):
- **Valor padrão de máquina:** `R$ 6.000,00` (padronizado para todas as máquinas, editável em *Parâmetros & Materiais*).
- **Tarifa de energia:** `R$ 0,954 / kWh`.
- **Potência elétrica (Watts):** inferida automaticamente por modelo (`Ender 3`: 270W, `K1 / Ender 3 S1 / Ender 5 S1`: 350W, `Ender 5 Plus`: 500W, `Flashforge AD5X`: 650W, `K1 Max`: 1000W, `Ender 5 Max`: 1250W), editável por equipamento em `equipamentos.potencia_watts`, com opção de toggle para potência global fixa (`220W`).
- **Depreciação:** mantida fiel à célula `C37` da planilha `((valor_maquina / vida_util_anos) / 365) / 12` (~R$ 1,37 por orçamento).
- **Payback:** `valor_maquina / (8h × 20 dias × 12 meses)` = `R$ 3,125/h × tempo_total_horas`.
- **Manutenção e Falhas:** `10%` cada sobre o custo do material.
- **Diária administrativa (+20%):** `R$ 3,00` + Modelagem 3D + Custos extras.
- **Margem de venda:** `+100%` sobre o Custo de Produção (`Valor de Venda = Valor de Produção × 2`).
- **Subsídio de Pesquisa:** `-50%` aplicado **sobre o Valor Total (Valor de Venda)** para projetos com vínculo de pesquisa.
- **Materiais pré-cadastrados:** 18 filamentos em `materiais_impressao` (incluindo `HIPS SOLÚVEL` com densidade `1,04 g/cm³` e opção `"Sem filamento (cliente fornece)"`).

### Recursos da Interface
- **Aba Solicitações:** fila integrada ao Google Forms + Planilha de Controle, com filtros por Busca, Unidade, Status, **Técnico Responsável** e **Data (De/Até com calendário)**, e **4 KPIs dinâmicos** no topo que recalculam conforme os filtros ativos.
- **Calculadora (`src/components/orcamentos/CalculadoraOrcamentoModal.tsx`):**
  - Layout assimétrico de 12 colunas (8 cols de formulário em 4 cards + 4 cols de resumo lateral fixo com barra Material × Máquina, Valor Final e detalhamento expansível).
  - Ocupa toda a área útil à direita da Sidebar (`left-[260px]`).
  - Suporta múltiplas peças, entrada em `m` ou `mm`, opção de multiplicar ou não pela `Qtd. Peças` (padrão = valores totais do fatiador), filtro priorizando **Impressoras 3D FDM** (excluindo resinas/lavadoras/lasers).
  - **Prazo SLA (`src/utils/prazoUtil.ts`):** `Data da Solicitação` + **5 dias corridos**; se cair em sábado, domingo ou feriado (nacionais fixos, móveis pela Páscoa e municipais de Goiânia/GO: 24/05 e 24/10), ajusta automaticamente para o **próximo dia útil** e exibe contador dinâmico (`Faltam X dias`, `Vence hoje`, `Atrasado há X dias`).
  - **Atendimentos fora do Forms:** botão *Novo Orçamento (Presencial / WhatsApp)* com campo de origem, telefone e botão **WhatsApp** (abre resumo pronto em `wa.me`).
  - **Links do Google Drive:** `normalizarLinkDrive()` adiciona automaticamente `?authuser=ipelab.suporte@gmail.com` para evitar bloqueio de acesso quando o aluno compartilha apenas com a conta do laboratório.
  - **PDF:** gerado via `jsPDF` + `jspdf-autotable`.

---

## 3. Banco de Dados & Integração Bidirecional (Google Sheets ↔ Supabase)

### Scripts SQL (`manutencao-preventiva/supabase/`)
1. `orcamentos_schema.sql`: tabelas `materiais_impressao`, `parametros_orcamento`, `solicitacoes_servico`, `orcamentos`, `orcamento_itens` + coluna `equipamentos.potencia_watts`.
2. `sync_bidirecional.sql`: RPCs `ingestar_solicitacao_forms` e `exportar_resumo_orcamentos_forms` (protegidas por `webhook_token` da tabela `parametros_orcamento`).
3. `sync_controle_servico.sql`: RPCs `sincronizar_controle_servico` e `exportar_orcamentos_para_controle`.
   - **Regra definida:** o material oficial exibido na solicitação vem sempre do **Google Forms** (`s.material_solicitado`), e na exportação para a Planilha de Controle prioriza `s.material_solicitado` (preservando a cor, ex.: `PLA - PRETO`).

### Google Apps Scripts (ativos nas 2 planilhas online)
1. `google_apps_script_forms.gs` (planilha **`Solicitação de serviço: Impressão 3D`**, aba `Respostas ao formulário 1`):
   - Gatilho `onFormSubmit` envia novos pedidos em tempo real para o Supabase.
   - Menu `IPElab Portal` permite sincronização bidirecional (colunas `AA..AE`).
2. `google_apps_script_controle.gs` (planilha **`planilha de controle de serviço`**, aba `2026`):
   - Menu `IPElab Controle` cruza e sincroniza os serviços de `impressão 3D FDM` (Status, tempo, metragem, material, valor, técnico col `P`, máquina col `R`), protegido contra sobrescrita com valores genéricos.

---

## 4. Variáveis de Ambiente Necessárias (`.env.local` em casa)

```env
VITE_SUPABASE_URL=https://liyvnkjstmdvawyutqvg.supabase.co
VITE_SUPABASE_ANON_KEY=<mesma anon key do Supabase>
VITE_GOOGLE_CLIENT_ID=224738342762-13m531jb8r3oo65le3fdqje07psgq6l3.apps.googleusercontent.com
VITE_R2_MEDIA_URL=https://ipelab-media.ipelab-media-worker.workers.dev
```

---

## 5. Próximos Passos Planejados (Roadmap pós-validação da chefia)

A base do banco já nasce preparada (`solicitacoes_servico.tipo_servico`, `materiais_impressao.tipo_processo`/`unidade_preco`, `orcamento_itens.volume_ml`):
1. **Corte a Laser** (2º maior volume em 2026 — 141 serviços: área $\text{m}^2$ de MDF/acrílico + tempo).
2. **Impressão 3D Resina** (30 serviços: volume em $\text{ml}$ + tempo em horas).
3. **Demais serviços:** PCI (Proto 1S), Fresa, Escaneamento, Corte Metal e Modelagem 3D.
4. *(Opcional futuro)* Migrar a hospedagem do frontend Vite da Vercel para **Cloudflare Workers/Pages** com domínio próprio (ex.: `portal.ipelab.ufg.br`).
