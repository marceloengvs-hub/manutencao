import { useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import toast from 'react-hot-toast'

const R2_MEDIA_URL = (
  (import.meta.env.VITE_R2_MEDIA_URL as string | undefined) ||
  'https://ipelab-media.ipelab-media-worker.workers.dev'
).replace(/\/$/, '')

export function useStorage(bucket: string) {
  const [uploading, setUploading] = useState(false)

  const upload = useCallback(async (file: File, folder?: string): Promise<string | null> => {
    setUploading(true)
    try {
      // Se Cloudflare R2 Worker estiver configurado, envia direto para o R2 (10 GB grátis + egress ilimitado)
      if (R2_MEDIA_URL) {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) throw new Error('Sessão expirada. Faça login novamente.')

        const formData = new FormData()
        formData.append('file', file)
        formData.append('bucket', bucket)
        if (folder) formData.append('folder', folder)

        const res = await fetch(`${R2_MEDIA_URL}/upload`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        })

        const payload = (await res.json().catch(() => ({}))) as { url?: string; error?: string }
        if (!res.ok || !payload.url) {
          throw new Error(payload.error || 'Erro ao enviar imagem para Cloudflare R2')
        }
        return payload.url
      }

      // Fallback automático para Supabase Storage caso VITE_R2_MEDIA_URL não esteja configurado
      const ext = file.name.split('.').pop()
      const fileName = `${folder ? folder + '/' : ''}${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`

      const { error } = await supabase.storage.from(bucket).upload(fileName, file, {
        cacheControl: '3600',
        upsert: false,
      })

      if (error) throw error

      const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(fileName)
      return urlData.publicUrl
    } catch (err) {
      console.error(err)
      toast.error('Erro no upload da imagem')
      return null
    } finally {
      setUploading(false)
    }
  }, [bucket])

  const uploadMultiple = useCallback(async (files: File[], folder?: string): Promise<string[]> => {
    const urls: string[] = []
    for (const file of files) {
      const url = await upload(file, folder)
      if (url) urls.push(url)
    }
    return urls
  }, [upload])

  return { upload, uploadMultiple, uploading }
}
