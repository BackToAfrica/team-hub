import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const BUCKET = "team-vods";
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function youtubeId(input: string): string | null {
  let url: URL;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!["youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(host)) return null;
  let id = "";
  if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] || "";
  else if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
  else {
    const parts = url.pathname.split("/").filter(Boolean);
    if (["shorts", "live", "embed", "v"].includes(parts[0])) id = parts[1] || "";
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}
function safeDate(value: unknown): string | null {
  const s = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + "T00:00:00Z");
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}
function parseJsonResult(value: any): any {
  let candidate = value;
  if (Array.isArray(candidate)) candidate = candidate[0]?.data ?? candidate[0]?.text ?? candidate[0];
  if (candidate && typeof candidate === "object") {
    if (candidate.data !== undefined) candidate = candidate.data;
    else if (candidate.text !== undefined) candidate = candidate.text;
    else if (candidate.output !== undefined) candidate = candidate.output;
  }
  if (typeof candidate === "string") {
    const cleaned = candidate.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim();
    try { return JSON.parse(cleaned); } catch (_) {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (match) { try { return JSON.parse(match[0]); } catch (_) { /* keep raw */ } }
      return { raw_text: cleaned };
    }
  }
  return candidate && typeof candidate === "object" ? candidate : { raw_text: String(candidate ?? "") };
}
const playerRowSchema = () => (metadataSchema as any).properties.player_performance;
const metadataSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: ["string", "null"] },
    date: { type: ["string", "null"], description: "YYYY-MM-DD only when explicitly visible or reliably present in the recording; otherwise null." },
    opponent: { type: ["string", "null"] },
    map: { type: ["string", "null"], description: "Valorant map name for this specific map recording." },
    team_a_name: { type: ["string", "null"] },
    team_b_name: { type: ["string", "null"] },
    team_a_score: { type: ["integer", "null"] },
    team_b_score: { type: ["integer", "null"] },
    our_score: { type: ["integer", "null"], description: "Only populate if the provided our_team_name is visibly identifiable." },
    opponent_score: { type: ["integer", "null"] },
    score: { type: ["string", "null"], description: "Final score formatted as Team A score - Team B score, only if the final scoreboard is visible." },
    match_result: { type: ["string", "null"], enum: ["Win", "Loss", "Draw", null] },
    duration_seconds: { type: ["integer", "null"] },
    summary: { type: ["string", "null"] },
    player_performance: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      player: { type: ["string","null"] }, team: { type: ["string","null"], description: "Team name or side shown on the scoreboard for this player (e.g. the team name, or 'top'/'bottom')." }, agent: { type: ["string","null"] }, acs: { type: ["integer","null"], description: "Average combat score from the scoreboard." }, kills: { type: ["integer","null"] }, deaths: { type: ["integer","null"] }, assists: { type: ["integer","null"] }, first_kills: { type: ["integer","null"] }, first_deaths: { type: ["integer","null"] }, hs_kills: { type: ["integer","null"] }, notes: { type: ["string","null"] }, confidence: { type: "string", enum: ["high","medium","low","unknown"] }
    }, required: ["player","team","agent","acs","kills","deaths","assists","first_kills","first_deaths","hs_kills","notes","confidence"] } },
    round_timeline: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      round: { type: ["integer","null"] }, timestamp_seconds: { type: ["integer","null"] }, side: { type: ["string","null"] }, winner: { type: ["string","null"] }, score_after: { type: ["string","null"] }, description: { type: "string" }, notable_players: { type: "array", items: { type: "string" } }, confidence: { type: "string", enum: ["high","medium","low","unknown"] }
    }, required: ["round","timestamp_seconds","side","winner","score_after","description","notable_players","confidence"] } },
    opening_duels: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      round: { type: ["integer","null"] }, timestamp_seconds: { type: ["integer","null"] }, first_kill_player: { type: ["string","null"] }, first_death_player: { type: ["string","null"] }, winner: { type: ["string","null"] }, context: { type: "string" }, confidence: { type: "string", enum: ["high","medium","low","unknown"] }
    }, required: ["round","timestamp_seconds","first_kill_player","first_death_player","winner","context","confidence"] } },
    clutches: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      round: { type: ["integer","null"] }, timestamp_seconds: { type: ["integer","null"] }, player: { type: ["string","null"] }, situation: { type: "string" }, outcome: { type: ["string","null"] }, confidence: { type: "string", enum: ["high","medium","low","unknown"] }
    }, required: ["round","timestamp_seconds","player","situation","outcome","confidence"] } },
    utility_events: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      round: { type: ["integer","null"] }, timestamp_seconds: { type: ["integer","null"] }, player: { type: ["string","null"] }, agent: { type: ["string","null"] }, ability: { type: ["string","null"] }, observation: { type: "string" }, impact: { type: ["string","null"] }, confidence: { type: "string", enum: ["high","medium","low","unknown"] }
    }, required: ["round","timestamp_seconds","player","agent","ability","observation","impact","confidence"] } },
    coaching_points: { type: "array", items: { type: "object", additionalProperties: false, properties: {
      timestamp_seconds: { type: ["integer","null"] }, player: { type: ["string","null"] }, area: { type: "string" }, issue: { type: "string" }, recommendation: { type: "string" }, priority: { type: "string", enum: ["High","Medium","Low"] }, confidence: { type: "string", enum: ["high","medium","low","unknown"] }
    }, required: ["timestamp_seconds","player","area","issue","recommendation","priority","confidence"] } },
    analysis_limitations: { type: "array", items: { type: "string" } },
    confidence: {
      type: "object",
      additionalProperties: false,
      properties: {
        title: { type: "string", enum: ["high", "medium", "low", "unknown"] },
        date: { type: "string", enum: ["high", "medium", "low", "unknown"] },
        map: { type: "string", enum: ["high", "medium", "low", "unknown"] },
        score: { type: "string", enum: ["high", "medium", "low", "unknown"] },
        opponent: { type: "string", enum: ["high", "medium", "low", "unknown"] }
      },
      required: ["title", "date", "map", "score", "opponent"]
    }
  },
  required: ["title", "date", "opponent", "map", "team_a_name", "team_b_name", "team_a_score", "team_b_score", "our_score", "opponent_score", "score", "match_result", "duration_seconds", "summary", "player_performance", "round_timeline", "opening_duels", "clutches", "utility_events", "coaching_points", "analysis_limitations", "confidence"]
};
const scoreboardSchema = {
  type: "object", additionalProperties: false,
  properties: {
    map: { type: ["string", "null"] },
    team_a_name: { type: ["string", "null"] }, team_b_name: { type: ["string", "null"] },
    team_a_score: { type: ["integer", "null"] }, team_b_score: { type: ["integer", "null"] },
    scoreboard_timestamp_seconds: { type: ["integer", "null"], description: "Seconds from video start where the clearest end-of-game scoreboard is visible." },
    player_performance: null as any,
    analysis_limitations: { type: "array", items: { type: "string" } },
  },
  required: ["map", "team_a_name", "team_b_name", "team_a_score", "team_b_score", "scoreboard_timestamp_seconds", "player_performance", "analysis_limitations"],
};
const SCOREBOARD_PROMPT = "This is a VALORANT match recording. Find the end-of-game scoreboard: the final Tab scoreboard or the post-match summary screen at the very end, when both teams are listed. " +
  "If there is no end screen, use the last Tab scoreboard shown in the video. Read every player row exactly as written: player name, team, agent, ACS, kills, deaths, assists, first kills/first bloods and first deaths if shown, headshot kills if shown. " +
  "Copy names character for character; never guess a name or a number. Use null for anything you can't read clearly and set confidence to low. Don't add players who aren't on the scoreboard. Return only data matching the JSON schema.";
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return response({ error: "Sign in as a team coach to import VODs." }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return response({ error: "Supabase function configuration is incomplete." }, 500);
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const token = auth.slice("Bearer ".length);
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return response({ error: "Your session is invalid or expired. Please sign in again." }, 401);
    const body = await req.json();
    const { data: staff, error: staffError } = await userClient.rpc("is_staff");
    if (staffError || staff !== true) {
      if (body?.action !== "get_media_url") return response({ error: "Only authorized team staff can manage VOD analysis." }, 403);
    }
    const apiKey = Deno.env.get("TWELVELABS_API_KEY");

    if (body?.action === "provider_status") {
      if (!apiKey) return response({ ok: false, configured: false, error: "TWELVELABS_API_KEY is not configured in Supabase Edge Function secrets." }, 503);
      const check = await fetch("https://api.twelvelabs.io/v1.3/indexes", {
        headers: { "x-api-key": apiKey, "Accept": "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      if (!check.ok) return response({ ok: false, configured: true, error: "TwelveLabs returned HTTP " + check.status + ": " + (await check.text()).slice(0, 220) }, 502);
      const data = await check.json();
      return response({ ok: true, configured: true, provider: "TwelveLabs", index_count: Array.isArray(data?.data) ? data.data.length : 0 });
    }

    if (body?.action === "get_media_url") {
      const reviewId = Number(body.review_id);
      if (!Number.isSafeInteger(reviewId) || reviewId <= 0) return response({ error: "Invalid review." }, 400);
      let review: any = null;
      if (staff === true) {
        const { data, error } = await userClient.from("reviews").select("id,vod,team_id").eq("id", reviewId).maybeSingle();
        if (error) return response({ error: error.message }, 400);
        review = data;
      } else {
        const { data, error } = await userClient.from("player_reviews").select("id,vod,team_id").eq("id", reviewId).maybeSingle();
        if (error || !data) return response({ error: "This VOD has not been shared with your account." }, 403);
        review = data;
      }
      if (!review?.vod?.startsWith("storage://" + BUCKET + "/")) return response({ error: "This review does not contain an uploaded video." }, 404);
      const path = review.vod.slice(("storage://" + BUCKET + "/").length);
      const { data: signed, error } = await admin.storage.from(BUCKET).createSignedUrl(path, 3600);
      if (error || !signed?.signedUrl) return response({ error: error?.message || "Could not create a secure playback link." }, 500);
      return response({ ok: true, url: signed.signedUrl, expires_in: 3600 });
    }

    if (body?.action === "ingest_upload") {
      if (!apiKey) return response({ error: "Video analysis is not configured yet. Add TWELVELABS_API_KEY to Supabase Edge Function secrets, then retry." }, 503);
      const storagePath = String(body.storage_path || "");
      const { data: teamId, error: teamError } = await userClient.rpc("my_team");
      if (teamError || !teamId || !storagePath.startsWith(String(teamId) + "/") || storagePath.includes("..")) return response({ error: "Invalid VOD upload location for this team." }, 403);
      const fileName = String(body.file_name || "match-vod.mp4").slice(0, 180);
      const storageUri = "storage://" + BUCKET + "/" + storagePath;
      const { data: signed, error: signError } = await admin.storage.from(BUCKET).createSignedUrl(storagePath, 86400);
      if (signError || !signed?.signedUrl) return response({ error: signError?.message || "Could not prepare the uploaded VOD for analysis." }, 500);

      const { data: review, error: reviewError } = await userClient.from("reviews").insert({
        vod: storageUri, link: null, title: "Analyzing " + fileName.replace(/\.[^.]+$/, ""),
        date: null, opponent: null, map: null, type: String(body.type || "Scrim").slice(0, 40),
        pov: String(body.pov || "").slice(0, 100) || null, whose: "Our team", summary: null, body: null,
        published: false
      }).select("id").single();
      if (reviewError) return response({ error: reviewError.message }, 400);

      const { data: job, error: jobError } = await userClient.from("vod_analysis_jobs").insert({
        review_id: review.id, source: "upload", source_url: storageUri, youtube_video_id: "upload_" + crypto.randomUUID().replace(/-/g, ""),
        video_title: fileName, status: "processing", stage: "submitting_video_for_analysis", progress: 15,
        provider: "twelvelabs", metadata: { imported_by: authData.user.id, storage_path: storagePath, file_name: fileName, file_size: Number(body.file_size) || null, our_team_name: String(body.our_team_name || "").slice(0, 100) || null }
      }).select("id").single();
      if (jobError) {
        await userClient.from("reviews").delete().eq("id", review.id);
        return response({ error: jobError.message }, 500);
      }

      const prompt = "Analyze this video as a competitive VALORANT match VOD. Extract metadata and a grounded coaching breakdown from visible evidence only. Never invent player names, kills, round outcomes, timestamps, utility usage, or dates. If the HUD or scoreboard is unreadable, use null or empty arrays and explain why. The match date must be explicitly visible or clearly stated; never use today. Identify only the map in this recording. Use the final scoreboard, not a half-time score. Our team name, if supplied: " + String(body.our_team_name || "not provided") + ". Only assign our/opponent scores if the team identity is clear. Include every player row from the end-of-game scoreboard (final Tab scoreboard or post-match screen: name, team, agent, ACS, K/D/A, first kills/deaths) copied exactly, important round timeline events, first-blood/first-death opening duels, clear 1vX clutches, notable visible utility usage/mistakes, and specific timestamped coaching points. Timestamps are seconds from video start. Keep lists concise and prioritize high-confidence evidence. Distinguish observed facts from recommendations. Return only data matching the JSON schema.";
      const analysisResponse = await fetch("https://api.twelvelabs.io/v1.3/analyze/tasks", {
        method: "POST",
        headers: { "x-api-key": apiKey, "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          model_name: "pegasus1.5",
          video: { type: "url", url: signed.signedUrl },
          prompt,
          temperature: 0.1,
          max_tokens: 8000,
          response_format: { type: "json_schema", json_schema: { name: "valorant_match_metadata", schema: metadataSchema } }
        }),
        signal: AbortSignal.timeout(30000)
      });
      if (!analysisResponse.ok) {
        const errText = await analysisResponse.text();
        await userClient.from("vod_analysis_jobs").update({ status: "failed", stage: "provider_error", error_message: "TwelveLabs HTTP " + analysisResponse.status + ": " + errText.slice(0, 500), progress: 0 }).eq("id", job.id);
        return response({ error: "TwelveLabs could not start analysis: " + errText.slice(0, 300), review_id: review.id }, 502);
      }
      const task = await analysisResponse.json();
      const { error: saveTaskError } = await userClient.from("vod_analysis_jobs").update({
        provider_task_id: task.task_id, status: "processing", stage: "extracting_match_metadata", progress: 25,
        metadata: { imported_by: authData.user.id, storage_path: storagePath, file_name: fileName, file_size: Number(body.file_size) || null, our_team_name: String(body.our_team_name || "").slice(0, 100) || null, provider_task_status: task.status }
      }).eq("id", job.id);
      if (saveTaskError) return response({ error: saveTaskError.message, review_id: review.id }, 500);
      return response({ ok: true, review_id: review.id, job_id: job.id, task_id: task.task_id, status: task.status }, 201);
    }

    if (body?.action === "read_scoreboard") {
      if (!apiKey) return response({ error: "Video analysis isn't set up yet. Add TWELVELABS_API_KEY to Supabase Edge Function secrets, then retry." }, 503);
      const reviewId = Number(body.review_id);
      const { data: review } = await userClient.from("reviews").select("id, vod").eq("id", reviewId).maybeSingle();
      if (!review?.vod?.startsWith("storage://" + BUCKET + "/")) return response({ error: "The scoreboard can only be read from an uploaded video file, not a YouTube or Twitch link." }, 400);
      const path = review.vod.slice(("storage://" + BUCKET + "/").length);
      const { data: signed, error: signError } = await admin.storage.from(BUCKET).createSignedUrl(path, 86400);
      if (signError || !signed?.signedUrl) return response({ error: signError?.message || "Could not prepare the video." }, 500);
      (scoreboardSchema.properties as any).player_performance = playerRowSchema();
      const start = await fetch("https://api.twelvelabs.io/v1.3/analyze/tasks", {
        method: "POST",
        headers: { "x-api-key": apiKey, "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ model_name: "pegasus1.5", video: { type: "url", url: signed.signedUrl }, prompt: SCOREBOARD_PROMPT, temperature: 0, max_tokens: 4000,
          response_format: { type: "json_schema", json_schema: { name: "valorant_scoreboard", schema: scoreboardSchema } } }),
        signal: AbortSignal.timeout(30000),
      });
      if (!start.ok) return response({ error: "TwelveLabs couldn't start reading the scoreboard: " + (await start.text()).slice(0, 300) }, 502);
      const task = await start.json();
      const { data: job } = await userClient.from("vod_analysis_jobs").select("id, metadata").eq("review_id", reviewId).eq("source", "upload").maybeSingle();
      const meta = { ...(job?.metadata || {}), kind: "scoreboard", scoreboard_requested_by: authData.user.id };
      if (job) {
        const { error } = await userClient.from("vod_analysis_jobs").update({ provider_task_id: task.task_id, status: "processing", stage: "reading_scoreboard", progress: 30, error_message: null, metadata: meta }).eq("id", job.id);
        if (error) return response({ error: error.message }, 500);
      } else {
        const { error } = await userClient.from("vod_analysis_jobs").insert({ review_id: reviewId, source: "upload", source_url: review.vod, youtube_video_id: "upload_" + crypto.randomUUID().replace(/-/g, ""),
          video_title: path.split("/").pop(), status: "processing", stage: "reading_scoreboard", progress: 30, provider: "twelvelabs", provider_task_id: task.task_id, metadata: meta });
        if (error) return response({ error: error.message }, 500);
      }
      return response({ ok: true, status: "processing", task_id: task.task_id });
    }

    if (body?.action === "poll_upload_analysis") {
      const reviewId = Number(body.review_id);
      const { data: job, error: jobError } = await userClient.from("vod_analysis_jobs").select("*").eq("review_id", reviewId).eq("source", "upload").maybeSingle();
      if (jobError || !job) return response({ error: jobError?.message || "No uploaded VOD analysis job was found." }, 404);
      if (job.status === "completed") return response({ ok: true, status: "completed", result: job.result || {} });
      if (job.status === "failed") return response({ ok: false, status: "failed", error: job.error_message || "Video analysis failed." });
      if (!job.provider_task_id || !apiKey) return response({ error: "The analysis task is not available yet." }, 409);
      const taskResponse = await fetch("https://api.twelvelabs.io/v1.3/analyze/tasks/" + encodeURIComponent(job.provider_task_id), {
        headers: { "x-api-key": apiKey, "Accept": "application/json" }, signal: AbortSignal.timeout(15000)
      });
      if (!taskResponse.ok) return response({ error: "Could not check analysis status: HTTP " + taskResponse.status }, 502);
      const task = await taskResponse.json();
      const status = String(task.status || "").toLowerCase();
      if (status === "failed" || status === "canceled") {
        const message = String(task.error?.message || task.message || "The video analysis provider could not process this recording.").slice(0, 600);
        await userClient.from("vod_analysis_jobs").update({ status: "failed", stage: status, error_message: message, progress: 0 }).eq("id", job.id);
        return response({ ok: false, status: "failed", error: message });
      }
      if (status !== "ready") {
        await userClient.from("vod_analysis_jobs").update({ status: "processing", stage: status || "processing", progress: 60 }).eq("id", job.id);
        return response({ ok: true, status: "processing", provider_status: status, progress: 60 });
      }
      const extracted = parseJsonResult(task.result ?? task.output ?? task.data ?? task);
      if (job.metadata?.kind === "scoreboard") {
        const rows = Array.isArray(extracted.player_performance) ? extracted.player_performance : [];
        const merged = { ...(job.result || {}), player_performance: rows, scoreboard: { map: extracted.map ?? null, team_a_name: extracted.team_a_name ?? null, team_b_name: extracted.team_b_name ?? null, team_a_score: extracted.team_a_score ?? null, team_b_score: extracted.team_b_score ?? null, timestamp_seconds: extracted.scoreboard_timestamp_seconds ?? null, limitations: extracted.analysis_limitations || [], read_at: new Date().toISOString() } };
        const { data: rv } = await userClient.from("reviews").select("map, score").eq("id", reviewId).maybeSingle();
        const fill: Record<string, unknown> = {};
        if (!rv?.map && extracted.map) fill.map = String(extracted.map).slice(0, 40);
        if (!rv?.score && Number.isInteger(extracted.team_a_score) && Number.isInteger(extracted.team_b_score)) { fill.score = extracted.team_a_score + "-" + extracted.team_b_score; fill.team_a_score = extracted.team_a_score; fill.team_b_score = extracted.team_b_score; }
        if (Object.keys(fill).length) await userClient.from("reviews").update(fill).eq("id", reviewId);
        await userClient.from("vod_analysis_jobs").update({ status: "completed", stage: "scoreboard_ready", progress: 100, result: merged, error_message: null, metadata: { ...(job.metadata || {}), kind: null } }).eq("id", job.id);
        return response({ ok: true, status: "completed", result: merged, scoreboard: true });
      }
      const date = safeDate(extracted.date);
      const teamAScore = Number.isInteger(extracted.team_a_score) ? extracted.team_a_score : null;
      const teamBScore = Number.isInteger(extracted.team_b_score) ? extracted.team_b_score : null;
      const patch: Record<string, unknown> = {
        title: String(extracted.title || "").slice(0, 180) || "VALORANT VOD review",
        date,
        opponent: String(extracted.opponent || "").slice(0, 120) || null,
        map: String(extracted.map || "").slice(0, 40) || null,
        score: String(extracted.score || (teamAScore !== null && teamBScore !== null ? teamAScore + "-" + teamBScore : "")).slice(0, 40) || null,
        team_a_name: String(extracted.team_a_name || "").slice(0, 100) || null,
        team_b_name: String(extracted.team_b_name || "").slice(0, 100) || null,
        team_a_score: teamAScore,
        team_b_score: teamBScore,
        our_score: Number.isInteger(extracted.our_score) ? extracted.our_score : null,
        opponent_score: Number.isInteger(extracted.opponent_score) ? extracted.opponent_score : null,
        match_result: ["Win", "Loss", "Draw"].includes(extracted.match_result) ? extracted.match_result : null,
        match_duration_seconds: Number.isInteger(extracted.duration_seconds) ? extracted.duration_seconds : null,
        summary: String(extracted.summary || "").slice(0, 5000) || null
      };
      const { error: reviewUpdateError } = await userClient.from("reviews").update(patch).eq("id", reviewId);
      if (reviewUpdateError) return response({ error: "Analysis finished, but match details could not be saved: " + reviewUpdateError.message }, 500);
      await userClient.from("vod_analysis_jobs").update({
        status: "completed", stage: "metadata_ready", progress: 100,
        result: extracted, error_message: null
      }).eq("id", job.id);
      return response({ ok: true, status: "completed", result: extracted, review: patch });
    }

    const rawUrl = String(body?.url || "").trim();
    const videoId = youtubeId(rawUrl);
    if (!videoId) return response({ error: "Enter a valid YouTube video, Shorts, or live URL." }, 400);
    const canonicalUrl = "https://www.youtube.com/watch?v=" + videoId;
    let youtubeMeta: Record<string, unknown> = {};
    let metadataStatus = "unavailable";
    try {
      const oembed = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(canonicalUrl), {
        signal: AbortSignal.timeout(8000), headers: { "User-Agent": "TeamHub-VOD-Importer/1.0" }
      });
      if (oembed.ok) { youtubeMeta = await oembed.json(); metadataStatus = "available"; }
    } catch (_) { /* Restricted videos can still be registered for later authorized processing. */ }
    const title = String(body?.title || youtubeMeta.title || "YouTube VOD review").slice(0, 180);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.date || "")) ? body.date : new Date().toISOString().slice(0, 10);
    const reviewPayload = {
      vod: canonicalUrl, link: canonicalUrl, title, date,
      opponent: String(body?.opponent || "").slice(0, 120) || null,
      map: String(body?.map || "").slice(0, 40) || null,
      type: String(body?.type || "Scrim").slice(0, 40),
      pov: String(body?.pov || "").slice(0, 100) || null,
      whose: "Our team", summary: null, body: null,
    };
    const { data: review, error: reviewError } = await userClient.from("reviews").insert(reviewPayload).select("id").single();
    if (reviewError) {
      const forbidden = reviewError.code === "42501" || /row-level security|permission denied/i.test(reviewError.message);
      return response({ error: forbidden ? "Only authorized team staff can add VODs." : reviewError.message }, forbidden ? 403 : 400);
    }
    const { data: job, error: jobError } = await userClient.from("vod_analysis_jobs").insert({
      review_id: review.id, source: "youtube", source_url: canonicalUrl, youtube_video_id: videoId,
      video_title: String(youtubeMeta.title || title).slice(0, 500),
      channel_title: String(youtubeMeta.author_name || "").slice(0, 250) || null,
      thumbnail_url: String(youtubeMeta.thumbnail_url || "") || null,
      status: "awaiting_media", stage: "awaiting_authorized_video_asset", progress: 5,
      metadata: { oembed_status: metadataStatus, oembed: youtubeMeta, imported_by: authData.user.id },
    }).select("id,status,stage,progress").single();
    if (jobError) {
      await userClient.from("reviews").delete().eq("id", review.id);
      return response({ error: "The VOD was not queued: " + jobError.message }, 500);
    }
    return response({
      ok: true, review_id: review.id, job,
      video: { id: videoId, title: youtubeMeta.title || title, channel: youtubeMeta.author_name || null, thumbnail: youtubeMeta.thumbnail_url || null },
      next_step: "awaiting_authorized_video_asset",
      message: "YouTube link registered. Upload the actual video file to analyze it; a YouTube share link alone is not a raw downloadable media asset.",
    }, 201);
  } catch (error) {
    return response({ error: error instanceof Error ? error.message : "Unexpected VOD import error." }, 500);
  }
});
