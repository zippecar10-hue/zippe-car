import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://zippecar10-hue.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const OWNER = "zippecar10-hue";
const REPO = "zippe-car";
const WORKFLOW = "robot.yml";
const REF = "main";
const ALLOWED_EMAIL = "zippecar1.0@gmail.com";

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { ok: false, error: "Método não permitido." });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const githubToken = Deno.env.get("GITHUB_TOKEN");
    if (!supabaseUrl || !supabaseAnonKey || !githubToken) {
      return json(500, { ok: false, error: "Configuração incompleta da função." });
    }

    const bearer = req.headers.get("Authorization") || "";
    const token = bearer.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json(401, { ok: false, error: "Sessão Supabase ausente." });

    // Validar a identidade no Supabase Auth, sem confiar no e-mail enviado pelo navegador.
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user || user.email?.toLowerCase() !== ALLOWED_EMAIL) {
      return json(403, { ok: false, error: "Esta conta não tem autorização para controlar o robô." });
    }

    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    let endpoint = "";
    let method = "PUT";
    let payload: Record<string, unknown> | undefined;

    if (action === "run_now") {
      endpoint = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`;
      method = "POST";
      payload = { ref: REF };
    } else if (action === "pause") {
      endpoint = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/disable`;
    } else if (action === "resume") {
      endpoint = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/enable`;
    } else {
      return json(400, { ok: false, error: "Comando inválido." });
    }

    const gh = await fetch(endpoint, {
      method,
      headers: {
        "Accept": "application/vnd.github+json",
        "Authorization": `Bearer ${githubToken}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });

    if (!gh.ok) {
      console.error("GitHub API error:", gh.status, await gh.text());
      return json(502, {
        ok: false,
        error: "O GitHub não confirmou o comando. Verifique as permissões do token.",
        github_status: gh.status,
      });
    }

    const messages: Record<string, string> = {
      run_now: "Execução manual solicitada ao GitHub Actions.",
      pause: "Workflow pausado no GitHub Actions.",
      resume: "Workflow reativado no GitHub Actions.",
    };
    return json(200, { ok: true, action, message: messages[action] });
  } catch (e) {
    console.error("zippe-robot-control:", e);
    return json(500, { ok: false, error: "Erro interno ao processar o comando." });
  }
});
