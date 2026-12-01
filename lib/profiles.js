import { supabaseAdmin } from './supabase'

// Remember the NocoBase username for an email. Best-effort: never throws, so a
// missing user_profiles table (migration not run yet) can't break training.
export async function saveProfile(email, username, displayName) {
  const u = String(username || '').trim()
  if (!email || !u) return
  try {
    const row = { email, username: u, updated_at: new Date().toISOString() }
    const n = String(displayName || '').trim()
    if (n) row.display_name = n
    await supabaseAdmin.from('user_profiles').upsert(row, { onConflict: 'email' })
  } catch (err) {
    console.error('saveProfile failed', err)
  }
}

// { email: { username, displayName } } for the given emails. Empty on error.
export async function getProfiles(emails) {
  const list = [...new Set((emails || []).filter(Boolean))]
  if (!list.length) return {}
  try {
    const { data, error } = await supabaseAdmin.from('user_profiles').select('email, username, display_name').in('email', list)
    if (error) return {}
    return Object.fromEntries((data || []).map(p => [p.email, { username: p.username || '', displayName: p.display_name || '' }]))
  } catch {
    return {}
  }
}
