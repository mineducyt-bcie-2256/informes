import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const adminClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const ROLES_VALIDOS = ['programador', 'administrador', 'usuario', 'visitante']
const USERNAME_REGEX = /^[a-z0-9._-]{2,30}$/

function errorJson(error: string, status = 400) {
  return NextResponse.json({ error }, { status })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const fromRegistro = body.fromRegistro === true

    const email = String(body.email ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    const nombre = String(body.nombre ?? '').trim()
    const username = String(body.username ?? '').trim().toLowerCase()
    const cargo = String(body.cargo ?? '').trim() || null
    const empresa_supervision = String(body.empresa_supervision ?? '').trim() || null
    const institucion = String(body.institucion ?? '').trim() || null
    const rol = fromRegistro ? 'usuario' : String(body.rol ?? 'usuario')
    const activo = fromRegistro ? true : body.activo !== false

    if (!email || !password) return errorJson('Email y contraseña son requeridos')
    if (password.length < 6) return errorJson('La contraseña debe tener al menos 6 caracteres')
    if (!ROLES_VALIDOS.includes(rol)) return errorJson('Rol no válido')
    if (username && !USERNAME_REGEX.test(username)) {
      return errorJson('El nombre de usuario solo puede tener letras, números, punto, guion y guion bajo (2 a 30 caracteres)')
    }

    if (username) {
      const { data: existente, error: busquedaErr } = await adminClient
        .from('profiles')
        .select('id')
        .eq('username', username)
        .limit(1)
      if (busquedaErr) return errorJson('Error al verificar el nombre de usuario: ' + busquedaErr.message, 500)
      if (existente && existente.length > 0) return errorJson('Ese nombre de usuario ya está en uso.')
    }

    let userId: string

    if (fromRegistro) {
      const anonClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      )
      const origin = req.headers.get('origin') ?? process.env.NEXT_PUBLIC_SUPABASE_URL!.replace('.supabase.co', '.vercel.app')

      const { data, error } = await anonClient.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${origin}/login`, data: { nombre } },
      })
      if (error) {
        const msg = error.message.includes('already') || error.message.includes('registered')
          ? 'Ese correo ya está registrado.'
          : error.message
        return errorJson(msg)
      }
      userId = data.user?.id ?? ''
    } else {
      const { data, error } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nombre },
      })
      if (error) {
        const msg = error.message.includes('already') || error.message.includes('registered')
          ? 'Ese correo ya está registrado.'
          : error.message
        return errorJson(msg)
      }
      userId = data.user?.id ?? ''
    }

    if (!userId) return errorJson('No se pudo obtener el ID del usuario', 500)

    const { error: perfilErr } = await adminClient
      .from('profiles')
      .upsert({
        id: userId,
        username: username || null,
        nombre: nombre || null,
        cargo,
        rol,
        activo,
        email,
        empresa_supervision,
        institucion,
      }, { onConflict: 'id' })

    if (perfilErr) {
      await adminClient.auth.admin.deleteUser(userId)
      return errorJson('Error en perfil: ' + perfilErr.message, 500)
    }

    return NextResponse.json({ ok: true, userId })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error desconocido'
    return errorJson(msg, 500)
  }
}
