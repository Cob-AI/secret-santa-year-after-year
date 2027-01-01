function auth() {
  const joining = page === 'join'
  const title = joining
    ? me.setup
      ? 'Create your super admin login'
      : 'Create your password'
    : 'Welcome back'
  return (
    '<section class="compact"><h1>' +
    title +
    '</h1><p>' +
    (joining
      ? me.setup
        ? me.fictional === false
          ? 'This account manages everything. Use an email address you check.'
          : 'This account manages the preview. Use a sample email address.'
        : me.fictional
          ? 'Use your @example.org test address and a password just for this test.'
          : 'Use your email address from the ' +
            kin('family', 'group') +
            ' list and choose a password.'
      : me.fictional
        ? 'Use your @example.org test address to sign in.'
        : 'Sign in to reply or see your draw.') +
    '</p>' +
    form(
      joining && me.setup ? 'setup' : page,
      (joining && me.setup
        ? field('Name', 'name', 'text', 'autocomplete="name" maxlength="65"')
        : '') +
        field(
          'Email address',
          'email',
          'email',
          'inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" placeholder="alex@example.com"',
        ) +
        field(
          joining ? 'Create a password · 12 or more characters' : 'Password',
          'pass',
          'password',
          'minlength="12" maxlength="200" autocomplete="' +
            (joining ? 'new' : 'current') +
            '-password"',
        ),
      !joining ? 'Sign in' : me.setup ? title : 'Set password and sign in',
    ) +
    (joining
      ? me.setup
        ? ''
        : nav('login', 'Already have a password? Sign in')
      : nav('join', 'First visit') +
        '<p class="muted">Forgot your password? Ask the super admin to reset it.</p>') +
    '</section>'
  )
}
