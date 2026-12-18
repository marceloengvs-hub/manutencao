interface WorkerEnv {
  MEDIA_BUCKET: R2Bucket
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
  ALLOWED_ORIGINS?: string
}

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024 // 15 MB
const ALLOWED_MIME_PREFIXES = ['image/', 'application/pdf']

function getCorsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
  const origin = request.headers.get('Origin') || ''
  const allowedList = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const isAllowed =
    !origin ||
    allowedList.includes(origin) ||
    origin.endsWith('.vercel.app') ||
    origin.endsWith('.pages.dev') ||
    origin.endsWith('.workers.dev')

  return {
    'Access-Control-Allow-Origin': isAllowed && origin ? origin : allowedList[0] || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  }
}

function sanitizeSegment(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

async function validarUsuarioSupabase(request: Request, env: WorkerEnv): Promise<string | null> {
  const auth = request.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) return null
  const token = auth.slice(7).trim()
  if (!token) return null

  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
  })

  if (!res.ok) return null
  const user = (await res.json()) as { id?: string; email?: string }
  return user?.id || null
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    const cors = getCorsHeaders(request, env)

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return Response.json({ ok: true, service: 'ipelab-media' }, { headers: cors })
    }

    // Serve public media files from R2 with immutable edge caching (zero egress fees)
    if (url.pathname.startsWith('/files/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const key = decodeURIComponent(url.pathname.slice('/files/'.length))
      if (!key || key.includes('..')) {
        return Response.json({ error: 'Chave inválida' }, { status: 400, headers: cors })
      }

      const obj = await env.MEDIA_BUCKET.get(key)
      if (!obj) {
        return Response.json({ error: 'Arquivo não encontrado' }, { status: 404, headers: cors })
      }

      const headers = new Headers(cors)
      obj.writeHttpMetadata(headers)
      headers.set('etag', obj.httpEtag)
      headers.set('Cache-Control', 'public, max-age=31536000, immutable')

      return new Response(request.method === 'HEAD' ? null : obj.body, { headers })
    }

    // Authenticated upload to R2
    if (url.pathname === '/upload' && request.method === 'POST') {
      const userId = await validarUsuarioSupabase(request, env)
      if (!userId) {
        return Response.json({ error: 'Não autorizado. Faça login no Portal.' }, { status: 401, headers: cors })
      }

      let formData: FormData
      try {
        formData = await request.formData()
      } catch {
        return Response.json({ error: 'Corpo multipart/form-data inválido.' }, { status: 400, headers: cors })
      }

      const fileEntry = formData.get('file')
      if (!(fileEntry instanceof File)) {
        return Response.json({ error: 'Campo "file" obrigatório.' }, { status: 400, headers: cors })
      }

      if (fileEntry.size > MAX_FILE_SIZE_BYTES) {
        return Response.json({ error: 'Arquivo excede o limite de 15 MB.' }, { status: 413, headers: cors })
      }

      const contentType = fileEntry.type || 'application/octet-stream'
      const mimeOk = ALLOWED_MIME_PREFIXES.some((prefix) => contentType.startsWith(prefix))
      if (!mimeOk) {
        return Response.json({ error: 'Apenas imagens e PDFs são permitidos.' }, { status: 415, headers: cors })
      }

      const bucketSegment = sanitizeSegment(String(formData.get('bucket') || 'geral')) || 'geral'
      const folderRaw = String(formData.get('folder') || '').trim()
      const folderSegments = folderRaw
        .split('/')
        .map(sanitizeSegment)
        .filter(Boolean)

      const ext = sanitizeSegment(fileEntry.name.split('.').pop() || 'bin') || 'bin'
      const uniqueName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`
      const key = [bucketSegment, ...folderSegments, uniqueName].join('/')

      await env.MEDIA_BUCKET.put(key, fileEntry.stream(), {
        httpMetadata: {
          contentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
        customMetadata: {
          uploadedBy: userId,
          originalName: fileEntry.name.slice(0, 120),
        },
      })

      const publicUrl = `${url.origin}/files/${key}`
      console.log(JSON.stringify({ event: 'upload_ok', key, size: fileEntry.size, userId }))

      return Response.json({ ok: true, key, url: publicUrl }, { status: 201, headers: cors })
    }

    return Response.json({ error: 'Rota não encontrada' }, { status: 404, headers: cors })
  },
} satisfies ExportedHandler<WorkerEnv>
