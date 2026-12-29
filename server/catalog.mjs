import { z } from 'zod'
import { sql as statement } from '@payloadcms/db-postgres'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { hash, access, byId, bound, cms, check, first, sql, token } from './cms.mjs'

// Called while holding the campaign advisory lock. No external actions here.
const confirm = (record, body) => {
  check(body.confirm === true, 'Подтвердите удаление в диалоге.', 400)
  check(record.updatedAt === body.version, 'Данные уже изменились. Откройте запись заново.', 409)
}

export async function restoreStatus(lot) {
  const {
    rows: [prev],
  } = await sql.query(
    `SELECT version_status AS status FROM _lots_v
    WHERE parent_id=$1 AND version_campaign_id=$2 AND version_status!='archived' ORDER BY id DESC LIMIT 1`,
    [lot.id, lot.campaign],
  )
  const sold = prev
    ? prev.status === 'sold'
    : await first('receipts', { campaign: lot.campaign, lot: lot.id })
  return sold ? 'sold' : 'paused'
}

export async function deleteItem(c, user, body) {
  await access(user, c.id, true)
  const l = await bound('lots', body.id, c)
  check(l.status === 'archived', 'Удалять можно только вещи из архива.', 409)
  confirm(l, body)
  // Remove dependent records and Payload versions in a single transaction.
  // Mailstore and uploaded files are independent, possibly shared assets.
  const db = await sql.connect()
  try {
    await db.query('BEGIN')
    const key = [l.id, c.id]
    const lock = await db.query(
      "SELECT id FROM lots WHERE id=$1 AND campaign_id=$2 AND status='archived' FOR UPDATE",
      key,
    )
    check(lock.rowCount === 1, 'Вещь уже изменилась. Обновите страницу.', 409)
    const busy = await db.query(
      "SELECT id FROM activity WHERE lot_id=$1 AND campaign_id=$2 AND status IN ('queued','sending') LIMIT 1",
      key,
    )
    check(!busy.rowCount, 'Дождитесь окончания отправки.', 409)
    await db.query('DELETE FROM stream WHERE lot_id=$1 AND campaign_id=$2', key)
    await db.query('DELETE FROM activity WHERE lot_id=$1 AND campaign_id=$2', key)
    await db.query('DELETE FROM threads WHERE lot_id=$1 AND campaign_id=$2', key)
    await db.query('DELETE FROM routes WHERE lot_id=$1 AND campaign_id=$2', key)
    await db.query('DELETE FROM receipts WHERE lot_id=$1 AND campaign_id=$2', key)
    await db.query('DELETE FROM _lots_v WHERE parent_id=$1 AND version_campaign_id=$2', key)
    await db.query('DELETE FROM lots WHERE id=$1 AND campaign_id=$2', key)
    await db.query(
      `INSERT INTO stream(identity,campaign_id,kind,title,caption,highlight,occurred,created_at,updated_at)
      VALUES($1,$2,'system','Вещь удалена из архива',$3,false,now(),now(),now())`,
      ['removed:' + token(), c.id, l.details.code || 'L' + String(l.id).padStart(3, '0')],
    )
    await db.query('COMMIT')
    return { ok: true }
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}

export async function deleteShelf(c, user, body) {
  await access(user, c.id, true)
  const shelf = await bound('shelves', body.id, c)
  confirm(shelf, body)
  const expected = z.array(z.number().int().positive()).parse(body.items)
  const { rows } = await sql.query(
    'SELECT id,status FROM lots WHERE campaign_id=$1 AND shelf_id=$2 ORDER BY id',
    [c.id, shelf.id],
  )
  check(
    rows.length === expected.length && rows.every((r, i) => r.id === expected[i]),
    'Состав коллекции изменился. Откройте диалог ещё раз.',
    409,
  )
  const fallback = 'Без коллекции'
  const other = await sql.query('SELECT id FROM shelves WHERE campaign_id=$1 AND id<>$2 LIMIT 1', [
    c.id,
    shelf.id,
  ])
  let target = null
  if (rows.length && body.target != null) {
    target = await bound('shelves', z.number().int().positive().parse(body.target), c)
    check(target.id !== shelf.id && target.status !== 'archived', 'Выберите другую коллекцию.', 400)
  } else if (rows.length || !other.rowCount) {
    const {
      rows: [unassigned],
    } = await sql.query(
      "SELECT id FROM shelves WHERE campaign_id=$1 AND title=$2 AND id<>$3 AND status<>'archived' ORDER BY id LIMIT 1",
      [c.id, fallback, shelf.id],
    )
    if (unassigned) target = await byId('shelves', unassigned.id)
  }
  // Payload keeps normal versioning and event hooks, with one atomic commit.
  const transactionID = await cms.db.beginTransaction()
  check(transactionID != null, 'Не удалось начать перенос. Попробуйте ещё раз.', 503)
  const req = { transactionID }
  try {
    if (!target && (rows.length || !other.rowCount)) {
      target = await cms.create({
        collection: 'shelves',
        data: { campaign: c.id, title: fallback, status: 'running' },
        depth: 0,
        req,
      })
    }
    for (const row of rows) {
      const pause = row.status === 'running' && shelf.status !== 'running'
      await cms.update({
        collection: 'lots',
        id: row.id,
        depth: 0,
        req,
        data: { shelf: target.id, ...(pause ? { status: 'paused' } : {}) },
      })
    }
    // Payload's version_shelf_id is required even on past versions. Repoint
    // only the removed relation, including for lots already moved elsewhere.
    const tx = cms.db.sessions[transactionID].db
    await tx.execute(statement`UPDATE _lots_v v SET version_shelf_id=l.shelf_id FROM lots l
      WHERE v.parent_id=l.id AND v.version_shelf_id=${shelf.id} AND v.version_campaign_id=${c.id} AND l.campaign_id=${c.id}`)
    await cms.delete({ collection: 'shelves', id: shelf.id, depth: 0, req })
    await cms.create({
      collection: 'stream',
      depth: 0,
      req,
      data: {
        identity: 'removed:' + token(),
        campaign: c.id,
        kind: 'system',
        title: 'Коллекция удалена',
        caption:
          shelf.title + (rows.length ? ' · Перенесено в «' + target.title + '» · ' + rows.length : ''),
        occurred: new Date().toISOString(),
      },
    })
    await cms.db.commitTransaction(transactionID)
    return { ok: true, moved: rows.length, target: target?.id || null }
  } catch (e) {
    await cms.db.rollbackTransaction(transactionID)
    throw e
  }
}
// Preview belongs to the campaign being deleted, even from a different active tab.
export async function deletionPreview(c, user, db = sql) {
  check(c.creator === user.id, 'Удалить кампанию может только её владелец.')
  const {
    rows: [data],
  } = await db.query(
    `SELECT
    (SELECT count(*)::int FROM lots WHERE campaign_id=$1) AS items,
    (SELECT count(*)::int FROM lots WHERE campaign_id=$1 AND status='archived') AS archived,
    (SELECT count(*)::int FROM shelves WHERE campaign_id=$1) AS shelves,
    (SELECT count(*)::int FROM mediafiles WHERE campaign_id=$1) AS files,
    (SELECT count(*)::int FROM activity WHERE campaign_id=$1) AS events,
    (SELECT count(*)::int FROM activity WHERE campaign_id=$1 AND status='live') AS listings,
    (SELECT count(*)::int FROM activity WHERE campaign_id=$1 AND status='sending') AS sending,
    (SELECT count(*)::int FROM activity WHERE campaign_id=$1 AND status='queued') AS queued,
    (SELECT count(*)::int FROM dialog WHERE campaign_id=$1) AS messages,
    (SELECT count(*)::int FROM receipts WHERE campaign_id=$1) AS sales,
    (SELECT count(*)::int FROM vault WHERE campaign_id=$1) AS accounts,
    (SELECT max(updated_at) FROM activity WHERE campaign_id=$1) AS last_event,
    (SELECT max(updated_at) FROM shelves WHERE campaign_id=$1) AS last_shelf,
    (SELECT max(updated_at) FROM lots WHERE campaign_id=$1) AS last_item`,
    [c.id],
  )
  return { ...data, version: hash(JSON.stringify([c.id, c.updatedAt, data])) }
}
export async function deleteCampaign(c, user, body) {
  check(user.id === c.creator, 'Удалить кампанию может только её владелец.')
  check(body.confirm === true && body.id === c.id, 'Подтвердите удаление этой кампании.', 400)
  const db = await sql.connect()
  let files = []
  try {
    await db.query('BEGIN')
    const row = await db.query('SELECT id FROM campaigns WHERE id=$1 AND creator_id=$2 FOR UPDATE', [
      c.id,
      user.id,
    ])
    check(row.rowCount === 1, 'Кампания недоступна.', 404)
    const preview = await deletionPreview(c, user, db)
    check(
      body.version === preview.version,
      'Состав кампании изменился. Откройте подтверждение заново.',
      409,
    )
    check(!preview.sending, 'Дождитесь завершения текущей отправки.', 409)
    // Personal Gmail accounts and their mailstore entries are not owned by a campaign.
    for (const table of [
      'stream',
      'activity',
      'threads',
      'routes',
      'receipts',
      'dialog',
      'contacts',
      'runs',
    ]) {
      await db.query('DELETE FROM ' + table + ' WHERE campaign_id=$1', [c.id])
    }
    await db.query('DELETE FROM _lots_v WHERE version_campaign_id=$1', [c.id])
    await db.query('DELETE FROM lots WHERE campaign_id=$1', [c.id])
    await db.query('DELETE FROM _shelves_v WHERE version_campaign_id=$1', [c.id])
    await db.query('DELETE FROM shelves WHERE campaign_id=$1', [c.id])
    await db.query("DELETE FROM vault WHERE campaign_id=$1 AND kind='platform'", [c.id])
    files = (await db.query('DELETE FROM mediafiles WHERE campaign_id=$1 RETURNING token', [c.id])).rows
    await db.query('DELETE FROM _campaigns_v WHERE parent_id=$1', [c.id])
    await db.query('DELETE FROM campaigns WHERE id=$1', [c.id])
    await db.query('COMMIT')
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
  for (const f of files) {
    if (!/^[a-f0-9]{64}$/.test(f.token)) continue
    try {
      await unlink(path.join(process.env.MEDIA, f.token))
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('Campaign file cleanup failed', c.id, e.code)
    }
  }
  return { ok: true }
}
