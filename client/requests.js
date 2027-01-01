function message(text, error = false) {
  clearTimeout(noteTimer)
  note.hidden = !text
  note.className = error ? 'error' : ''
  note.textContent = text
  // The note is pinned under the header. A confirmation soon stops following the page.
  if (text && !error) noteTimer = setTimeout(() => note.classList.add('settled'), 5000)
}
class ConnectionError extends Error {}

function isView(result) {
  if (result?.role === 'public' && typeof result.fictional === 'boolean' && result.year === null)
    return result.setup === false
  if (!Number.isInteger(result?.year)) return false
  if (result.role === 'public') return typeof result.setup === 'boolean'
  if (
    !result.id ||
    !result.name ||
    typeof result.active !== 'boolean' ||
    !['open', 'locked', 'draft', 'released'].includes(result.phase) ||
    !Array.isArray(result.mine?.want) ||
    !Array.isArray(result.mine?.avoid) ||
    !result.names?.[result.id] ||
    !result.past
  )
    return false
  if (result.role === 'member') return true
  return (
    result.role === 'organizer' &&
    ['directory', 'inbox'].every((key) => Array.isArray(result[key])) &&
    !!result.people &&
    !!result.health?.state
  )
}

async function api(op, params = {}) {
  const request =
    op === 'view'
      ? { method: 'GET' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10000)
  let response, result
  try {
    response = await fetch('./api/' + op, {
      ...request,
      cache: 'no-store',
      mode: 'same-origin',
      // WebKit sends Origin: null on POST under the document's no-referrer
      // policy. Send only the origin to our own API, never a preview URL query.
      referrer: location.origin + '/',
      referrerPolicy: 'same-origin',
      signal: controller.signal,
    })
    result = await response.json()
  } catch (cause) {
    throw new ConnectionError('Response unavailable', { cause })
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok && op !== 'view' && typeof result?.error === 'string') {
    throw Error(result.error)
  }
  if (
    !response.ok ||
    !result ||
    typeof result !== 'object' ||
    (op === 'view' && !isView(result)) ||
    (op === 'reveal' && typeof result.name !== 'string') ||
    (['profileHistory', 'saveProfileHistory'].includes(op) &&
      !(Number.isInteger(result.through) && result.past)) ||
    (!['view', 'reveal'].includes(op) && result.ok !== true)
  ) {
    throw new ConnectionError('Incomplete response')
  }
  return result
}
