import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { runBuiltinStudioAgent } from "@/lib/ai/studio-agent";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publicKey) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  if (!token) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const supabase = createClient(url, publicKey,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false}});
  const { data: authData } = await supabase.auth.getUser(token);
  if (!authData.user) {
    return NextResponse.json({ error: "Invalid session." }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id, role, name")
    .eq("auth_user_id", authData.user.id).eq("active",true)
    .single();

  if(!profile)return NextResponse.json({error:"Active profile required."},{status:403});
  const userProfileId = profile?.id;
  const userRole = profile?.role;
  const userName = profile?.name || "Team Member";

  const body = (await request.json().catch(()=>({}))) as {
    messages?: Array<{ role: string; content: string }>;
    projectIdContext?: string;
  };
  const { messages, projectIdContext } = body??{};

  if (!body || !messages || !Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json({ error: "No messages provided." }, { status: 400 });
  }

  const latestMessage = messages[messages.length - 1]?.content || "";

  if(typeof latestMessage!=="string"||latestMessage.length>4000)return NextResponse.json({error:"Please shorten your request."},{status:400});
  try {
    const response = await runBuiltinStudioAgent({
      query: latestMessage,
      history: messages,
      projectIdContext,
      supabase,
      userProfileId,
      userRole,
      userName,
    });
    return NextResponse.json(response);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Studio Agent unavailable";
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
