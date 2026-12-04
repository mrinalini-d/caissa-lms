import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { getAdminEmail } from '@/lib/session'
import { getProfiles } from '@/lib/profiles'

export async function GET(request) {
  if (!(await getAdminEmail())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const params = request.nextUrl.searchParams
  const emailFilter = params.get('email')?.trim().toLowerCase()
  const from = params.get('from') // yyyy-mm-dd
  const to = params.get('to')     // yyyy-mm-dd

  const { data: modules, error: modErr } = await supabaseAdmin
    .from('modules')
    .select('id, title, chapter_id, chapters(title)')
  if (modErr) return NextResponse.json({ error: modErr.message }, { status: 500 })
  const { data: quizRows } = await supabaseAdmin.from('questions').select('module_id')
  const quizModuleIds = new Set((quizRows || []).map(q => q.module_id))
  const totals = { modules: modules.length, quizzes: modules.filter(m => quizModuleIds.has(m.id)).length }
  const moduleInfo = Object.fromEntries(modules.map(m => [m.id, { title: m.title, chapterTitle: m.chapters?.title }]))

  let progressQuery = supabaseAdmin
    .from('user_progress')
    .select('*')
  if (emailFilter) progressQuery = progressQuery.ilike('user_email', `%${emailFilter}%`)
  if (from) progressQuery = progressQuery.gte('updated_at', from)
  if (to) progressQuery = progressQuery.lte('updated_at', `${to}T23:59:59`)
  const { data: progress, error: progErr } = await progressQuery
  if (progErr) return NextResponse.json({ error: progErr.message }, { status: 500 })

  let attemptsQuery = supabaseAdmin
    .from('quiz_attempts')
    .select('user_email, module_id, score_pct, passed, answers, created_at')
    .order('created_at', { ascending: false })
  if (emailFilter) attemptsQuery = attemptsQuery.ilike('user_email', `%${emailFilter}%`)
  if (from) attemptsQuery = attemptsQuery.gte('created_at', from)
  if (to) attemptsQuery = attemptsQuery.lte('created_at', `${to}T23:59:59`)
  const { data: attempts, error: attErr } = await attemptsQuery
  if (attErr) return NextResponse.json({ error: attErr.message }, { status: 500 })

  // attempts is ordered created_at desc, so the first hit per user+module is the latest.
  const lastAttemptAt = {}
  for (const a of attempts) {
    const key = `${a.user_email}:${a.module_id}`
    if (!(key in lastAttemptAt)) lastAttemptAt[key] = a.created_at
  }

  const byUser = {}
  function getUser(email) {
    if (!byUser[email]) {
      byUser[email] = {
        email,
        name: email.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
        videosWatched: 0,
        quizzesPassed: 0,
        modulesCompleted: 0,
        totalAttempts: 0,
        avgScorePct: 0,
        lastActivityAt: null,
        modules: [],
        attempts: [],
      }
    }
    return byUser[email]
  }

  for (const p of progress) {
    const u = getUser(p.user_email)
    if (p.video_watched) u.videosWatched++
    if (p.quiz_passed && quizModuleIds.has(p.module_id)) u.quizzesPassed++
    if (p.quiz_passed && p.video_watched) u.modulesCompleted++
    const info = moduleInfo[p.module_id] || {}
    const lastAttempt = lastAttemptAt[`${p.user_email}:${p.module_id}`]
    u.modules.push({
      moduleId: p.module_id,
      moduleTitle: info.title,
      chapterTitle: info.chapterTitle,
      videoWatched: p.video_watched,
      watchPct: p.video_watched ? 100 : (p.watch_pct || 0),
      videoWatchedAt: p.video_watched_at,
      quizPassed: p.quiz_passed,
      bestScorePct: p.best_score_pct,
      attempts: p.attempts,
      completedAt: p.completed_at,
      retryAllowed: !!(p.cooldown_cleared_at && lastAttempt && p.cooldown_cleared_at >= lastAttempt),
    })
    if (!u.lastActivityAt || p.updated_at > u.lastActivityAt) u.lastActivityAt = p.updated_at
  }

  for (const a of attempts) {
    const u = getUser(a.user_email)
    const info = moduleInfo[a.module_id] || {}
    u.totalAttempts++
    u.attempts.push({
      moduleTitle: info.title,
      chapterTitle: info.chapterTitle,
      scorePct: a.score_pct,
      passed: a.passed,
      answers: a.answers,
      createdAt: a.created_at,
    })
    if (!u.lastActivityAt || a.created_at > u.lastActivityAt) u.lastActivityAt = a.created_at
  }

  const profiles = await getProfiles(Object.keys(byUser))
  const users = Object.values(byUser).map(u => ({
    ...u,
    username: profiles[u.email]?.username || '',
    ...(profiles[u.email]?.displayName ? { name: profiles[u.email].displayName } : {}),
    avgScorePct: u.attempts.length
      ? Math.round(u.attempts.reduce((s, a) => s + a.scorePct, 0) / u.attempts.length)
      : 0,
  })).sort((a, b) => (b.lastActivityAt || '').localeCompare(a.lastActivityAt || ''))

  return NextResponse.json({ users, totals })
}
