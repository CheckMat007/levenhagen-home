import {
  AlertCircle,
  ArrowLeft,
  BrainCircuit,
  CheckCircle2,
  CircleHelp,
  ListPlus,
  ListChecks,
  Mic,
  ShieldCheck,
  ShoppingCart,
  Speaker,
  XCircle,
  Wallet,
  Wrench,
} from "lucide-react";
import Link from "next/link";

const cardClass = "rounded-2xl bg-white p-5 shadow-card sm:p-6";
const quoteClass = "mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm font-medium leading-relaxed text-slate-800";

function SpeechExample({ say, hears }: { say: string; hears: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><Mic size={15} /> Você diz</p>
      <p className={quoteClass}>“{say}”</p>
      <p className="mt-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><Speaker size={15} /> A Alexa responde</p>
      <p className="mt-2 rounded-xl bg-blue-50 px-4 py-3 text-sm leading-relaxed text-slate-800">“{hears}”</p>
    </div>
  );
}

export default function AlexaTutorialPage() {
  return (
    <main className="min-h-[100svh] bg-[#F2F2F7] px-4 pb-10 pt-[calc(env(safe-area-inset-top)+16px)] sm:px-6 sm:pb-12 md:px-8">
      <div className="mx-auto max-w-5xl">
        <Link href="/" className="mb-4 inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-ios-blue hover:bg-white/70">
          <ArrowLeft size={18} /> Voltar ao LarEmDia
        </Link>

        <header className="rounded-3xl bg-gradient-to-br from-[#007AFF] to-[#6558D3] p-6 text-white shadow-card sm:p-8">
          <div className="flex items-start gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/15"><Mic size={23} /></div>
            <div>
              <p className="text-sm font-semibold text-white/75">Guia de comandos por voz</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Tutorial da Alexa</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85">Consulte e atualize a despensa, o financeiro, as tarefas, as manutenções e a Inteligência LarEmDia por voz.</p>
            </div>
          </div>
        </header>

        <section className="mt-5 flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-relaxed text-blue-950">
          <ShieldCheck className="mt-0.5 shrink-0 text-ios-blue" size={20} />
          <p><strong>As consultas respondem na hora.</strong> Toda alteração é repetida pela Alexa e só é gravada depois de você dizer “sim”. “Não” cancela sem salvar. O fluxo de criação de tarefa também pergunta quem cria e quem ficará responsável.</p>
        </section>

        <p className="mt-6 text-sm leading-relaxed text-gray-600">Para os exemplos abaixo, diga “Alexa, abrir LarEmDia” e, quando a skill responder, fale o comando. Em pedidos que combinam valor e nome livre, a Alexa coleta primeiro o valor e depois pergunta pelo nome. As alterações pedem “sim” ou “não” antes de continuar.</p>

        <div className="mt-3 grid gap-5 lg:grid-cols-2">
          <section className={cardClass}>
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-ios-blue"><ListPlus size={20} /></div>
              <div><h2 className="text-lg font-bold">Adicionar à lista</h2><p className="text-xs text-gray-500">O principal comando da skill</p></div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-gray-600">Abra a skill e diga o comando desejado. Para adicionar um item à lista de compras, fale o nome do produto. Também são aceitas estas formas:</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {["adicionar leite", "adicione arroz", "anotar detergente", "colocar na lista de compras café", "coloque na lista de compras sabão"].map((phrase) => (
                <span key={phrase} className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">“{phrase}”</span>
              ))}
            </div>
            <div className="mt-4 space-y-3">
              <SpeechExample say="Alexa, abrir LarEmDia." hears="Posso ajudar com despensa, compras, financeiro, tarefas e manutenções. Por exemplo, pergunte: qual é o saldo do mês, ou diga: adicionar leite." />
              <SpeechExample say="Adicionar leite." hears="Adicionar leite à lista de compras, marcando o estoque como baixo? Confirma? Diga sim para continuar ou não para cancelar." />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-gray-500">Depois do “sim”, a Alexa confirma que adicionou. Se já existir um item com o mesmo nome, o estoque é marcado como zero; se não, ele é criado com mínimo de 1. Para apenas consultar, diga “ler a lista de compras”.</p>
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-green-50 text-ios-green"><ShoppingCart size={20} /></div>
              <div><h2 className="text-lg font-bold">O que acontece no app</h2><p className="text-xs text-gray-500">Como a lista é atualizada</p></div>
            </div>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-gray-600">
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 shrink-0 text-ios-green" size={17} /><span>Se o item já existe com o mesmo nome, o LarEmDia marca o estoque como zero para ele entrar na lista.</span></li>
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 shrink-0 text-ios-green" size={17} /><span>Se for um item novo, ele é cadastrado com estoque zero e aparece entre os itens a repor.</span></li>
              <li className="flex gap-2"><AlertCircle className="mt-0.5 shrink-0 text-ios-orange" size={17} /><span>Para “adicionar à lista”, diga apenas o nome do produto. Para cadastrar ou consumir quantidades, use os comandos de estoque abaixo.</span></li>
            </ul>
            <div className="mt-4 rounded-xl bg-orange-50 p-4 text-sm leading-relaxed text-orange-950">
              <strong>Dica:</strong> use sempre o mesmo nome do item cadastrado. Por exemplo, se na despensa está “Sabão líquido”, diga esse nome; “sabão” pode ser entendido como um item diferente.
            </div>
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-purple-50 text-purple-700"><CircleHelp size={20} /></div>
              <div><h2 className="text-lg font-bold">Ajuda e encerramento</h2><p className="text-xs text-gray-500">Comandos padrão da Alexa</p></div>
            </div>
            <div className="mt-4 space-y-3">
              <SpeechExample say="Alexa, ajuda." hears="Você pode perguntar pelo saldo, contas, estoque, lista de compras, tarefas e manutenções. Também pode registrar receitas, despesas, tarefas e consumo. Toda alteração pede confirmação." />
              <SpeechExample say="Cancelar." hears="Tudo bem. Cancelei a conversa." />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">“Parar” encerra a conversa. Para cancelar uma gravação durante a confirmação, diga “não”.</p>
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-red-50 text-ios-red"><XCircle size={20} /></div>
              <div><h2 className="text-lg font-bold">Limites da skill</h2><p className="text-xs text-gray-500">O que continua fora do LarEmDia</p></div>
            </div>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-gray-600">
              <li>• Ligar/desligar interruptores, tomadas, LEDs ou TV pelo LarEmDia. Use as skills oficiais desses dispositivos na Alexa.</li>
              <li>• Capturar diretamente o anúncio de fim de ciclo da skill LG ThinQ.</li>
            </ul>
            <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">A lava-roupas LG é consultada separadamente. Quando configurado, o estado pode levar até 15 minutos para atualizar; essa integração é somente de leitura.</p>
          </section>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <section className={cardClass}>
            <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-ios-blue"><ListPlus size={20} /></div><h2 className="text-lg font-bold">Início e despensa</h2></div>
            <CommandList items={[
              ["resumo da casa", "Saldo do mês, contas pendentes, itens para repor, tarefas pendentes e manutenções vencidas."],
              ["consultar a despensa", "Lê até cinco itens e suas quantidades."],
              ["ler a lista de compras", "Lê até cinco itens abaixo do mínimo."],
              ["cadastrar item com 2 litros", "Quando a Alexa perguntar o nome, responda: “produto leite”. Também pode informar mínimo e categoria no primeiro comando."],
              ["consumir 100 mililitros", "Quando a Alexa perguntar qual item, responda: “item sabão”. Registra o consumo no histórico."],
              ["repor 1 litro", "Quando a Alexa perguntar qual item, responda: “item sabão”. Reabastece o estoque."],
              ["consumir sabão", "Sem quantidade, registra o passo padrão de consumo para esse item."],
              ["excluir item sabão", "Pede confirmação; exclui o item e seu histórico, sem possibilidade de desfazer."],
              ["finalizar compra da despensa por 150 reais", "Pede confirmação; repõe itens baixos e lança a despesa da compra."],
            ]} />
            <p className="mt-3 text-xs leading-relaxed text-gray-500">Unidades suportadas: un, L, ml, Kg e g. Para registrar quantidade, diga primeiro quantidade e unidade; quando a Alexa perguntar, informe o nome do item. A unidade falada é convertida para a unidade cadastrada.</p>
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-green-50 text-ios-green"><Wallet size={20} /></div><h2 className="text-lg font-bold">Financeiro</h2></div>
            <CommandList items={[
              ["qual é o saldo do mês", "Resume entradas, despesas, saldo e contas pendentes da família."],
              ["saldo do perfil Ana", "Resume as movimentações daquele perfil."],
              ["ler extrato do perfil Ana", "Lê as cinco movimentações mais recentes daquele perfil."],
              ["contas pendentes do perfil Ana", "Lê as contas não pagas associadas àquele perfil."],
              ["quais são as contas pendentes", "Lê até cinco contas e seus vencimentos."],
              ["ler o extrato", "Lê as cinco movimentações mais recentes."],
              ["registrar despesa de 45 reais", "Quando a Alexa perguntar, diga: “descrição almoço”. A data também pode ser incluída no primeiro comando."],
              ["registrar receita de 300 reais", "Quando a Alexa perguntar, diga: “descrição venda”. Por padrão fica compartilhada com a família."],
              ["adicionar conta de 200 reais vencendo 15 de janeiro", "Quando a Alexa perguntar, diga: “nome da conta luz”. Se não disser vencimento, ela pede a data depois."],
              ["adicionar conta recorrente de 200 reais", "Informe o nome e o vencimento quando a Alexa perguntar. Marca a conta como recorrente; não cria contas futuras automaticamente."],
              ["pagar a conta luz", "Pede confirmação, marca a conta paga e cria a despesa correspondente."],
            ]} />
            <p className="mt-3 text-xs leading-relaxed text-gray-500">Depois que a Alexa pedir a descrição, você pode dizer, por exemplo, “descrição almoço na categoria Moradia para o perfil Ana”. Sem perfil explícito, o lançamento fica compartilhado com a família; sem categoria, usa “Outros”. Datas e valores são repetidos para confirmação antes da gravação.</p>
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-purple-50 text-purple-700"><ListChecks size={20} /></div><h2 className="text-lg font-bold">Tarefas da casa</h2></div>
            <CommandList items={[
              ["quais tarefas estão pendentes", "Lê até cinco tarefas em aberto, prazos e responsáveis."],
              ["criar tarefa limpar a varanda", "A Alexa pergunta quem criou, depois quem será responsável (ou “sem responsável”) e pede confirmação."],
              ["criar tarefa regar as plantas", "Para incluir prazo, diga “prazo em amanhã” durante o cadastro, antes de responder quem criou a tarefa."],
              ["concluir a tarefa limpar a varanda", "Pede confirmação antes de concluir."],
              ["reabrir a tarefa limpar a varanda", "Pede confirmação antes de reabrir."],
            ]} />
            <p className="mt-3 text-xs leading-relaxed text-gray-500">Ao ser perguntado, diga “criada por [perfil]” e depois “responsável [perfil]” ou “sem responsável”. Os nomes precisam corresponder aos perfis cadastrados.</p>
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-orange-50 text-ios-orange"><Wrench size={20} /></div><h2 className="text-lg font-bold">Manutenções</h2></div>
            <CommandList items={[
              ["quais manutenções estão próximas", "Lê o progresso e a próxima data quando houver."],
              ["agendar manutenção a cada 6 meses", "Quando a Alexa perguntar o nome, diga: “nome da manutenção filtro de água”. Calcula o próximo vencimento."],
              ["agendar manutenção a cada 100 horas com custo estimado de 250 reais", "Quando a Alexa perguntar o nome, diga: “nome da manutenção filtro do ar”."],
              ["registrar 10 horas de uso", "Quando a Alexa perguntar qual manutenção, diga: “manutenção filtro do ar”. A unidade precisa corresponder ao cadastro."],
              ["dar baixa na manutenção filtro de água", "Pede confirmação e calcula o próximo vencimento, sem lançar custo."],
              ["concluir manutenção com custo filtro de água", "Pede confirmação e lança o custo estimado como despesa."],
            ]} />
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><BrainCircuit size={20} /></div><h2 className="text-lg font-bold">Inteligência LarEmDia</h2></div>
            <CommandList items={[
              ["perguntar à inteligência quais temperos podem acabar", "Consulta estoque, histórico de uso, movimentações e manutenções."],
              ["gerar uma dica sobre como economizar na despensa", "A resposta é resumida em voz e salva inteira na área de IA do app."],
            ]} />
            <p className="mt-3 text-xs leading-relaxed text-gray-500">Requer `GEMINI_API_KEY` no servidor. A Alexa não deve inventar dados; confira no app recomendações ou respostas longas.</p>
          </section>

          <section className={cardClass}>
            <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700"><CircleHelp size={20} /></div><h2 className="text-lg font-bold">Perfis e privacidade</h2></div>
            <CommandList items={[
              ["quais perfis existem", "Lê os perfis atuais."],
              ["criar perfil Ana", "Pede confirmação antes de adicionar um perfil."],
              ["renomear perfil Ana para Aninha", "Pede confirmação antes de alterar o nome."],
            ]} />
            <p className="mt-3 text-xs leading-relaxed text-gray-500">A skill é privada, mas qualquer pessoa perto de um Echo habilitado pode falar com ela. Consultas financeiras são lidas em voz alta; use com cuidado em ambientes compartilhados.</p>
          </section>
        </div>

        <section className={`${cardClass} mt-5`}>
          <h2 className="text-lg font-bold">Antes de testar</h2>
          <ol className="mt-4 grid gap-3 text-sm leading-relaxed text-gray-600 sm:grid-cols-2">
            <li className="rounded-xl bg-slate-50 p-4"><strong className="text-gray-900">1. Atualize o modelo:</strong> importe `alexa/interactionModels/custom/pt-BR.json` no Developer Console, salve e construa o modelo de Português (Brasil).</li>
            <li className="rounded-xl bg-slate-50 p-4"><strong className="text-gray-900">2. Configure o servidor:</strong> mantenha o endpoint HTTPS `https://SEU-DOMINIO/api/alexa/skill`, com `ALEXA_SKILL_ID` e `SUPABASE_SERVICE_ROLE_KEY` apenas no servidor.</li>
            <li className="rounded-xl bg-slate-50 p-4"><strong className="text-gray-900">3. Atualize o Supabase:</strong> execute novamente `supabase/schema.sql` no SQL Editor para criar as funções seguras de estoque, pagamento e manutenção usadas pela skill.</li>
            <li className="rounded-xl bg-slate-50 p-4"><strong className="text-gray-900">4. Teste:</strong> habilite a skill de desenvolvimento na mesma conta Amazon configurada e diga “Alexa, abrir LarEmDia”. IA também requer `GEMINI_API_KEY`.</li>
          </ol>
          <p className="mt-4 text-xs leading-relaxed text-gray-500">A skill opera sobre a única casa cadastrada. Se a Alexa não encontrar a skill, confirme o modo de teste, a conta Amazon e o nome de invocação “LarEmDia”. Nunca coloque `SUPABASE_SERVICE_ROLE_KEY` no navegador nem em uma variável `NEXT_PUBLIC_*`.</p>
        </section>

        <div className="mt-6 text-center">
          <Link href="/" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-ios-blue px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-600">
            <ArrowLeft size={17} /> Voltar ao LarEmDia
          </Link>
        </div>
      </div>
    </main>
  );
}

function CommandList({ items }: { items: [string, string][] }) {
  return (
    <ul className="mt-4 space-y-3">
      {items.map(([command, description]) => (
        <li key={command} className="rounded-xl bg-slate-50 p-3">
          <p className="font-mono text-xs font-semibold text-slate-800">Diga: “{command}”</p>
          <p className="mt-1 text-xs leading-relaxed text-gray-600">{description}</p>
        </li>
      ))}
    </ul>
  );
}
