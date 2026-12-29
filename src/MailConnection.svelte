<script>
  let { d = $bindable() } = $props()
  let separate = $state(false)
  let domain = $derived(d.address?.trim().split('@')[1]?.toLowerCase() || '')
  function toggle() {
    separate = !separate
    if (!separate) {
      delete d.smtpUser
      delete d.smtpPassword
    }
  }
</script>

<label>
  Адрес почты<input
    type="email"
    required
    autocomplete="email"
    placeholder="shop@example.org"
    bind:value={d.address}
  />
</label>
<label>
  Пароль приложения или почты<input
    type="password"
    required
    maxlength="512"
    autocomplete="off"
    bind:value={d.password}
  />
</label>

<div class="servers">
  <label>
    Получение<select bind:value={d.protocol}>
      <option value="imap">IMAP · 993</option><option value="pop3">POP3 · 995</option>
    </select>
  </label>
  <label>
    Сервер входящих<input
      required
      placeholder={d.protocol + '.' + (domain || 'example.org')}
      bind:value={d.host}
      autocapitalize="none"
      spellcheck="false"
    />
  </label>
  <label>
    Отправка<select bind:value={d.smtpPort}>
      <option value={465}>SMTP · 465 TLS</option><option value={587}>SMTP · 587 STARTTLS</option>
    </select>
  </label>
  <label>
    Сервер исходящих<input
      required
      placeholder={'smtp.' + (domain || 'example.org')}
      bind:value={d.smtpHost}
      autocapitalize="none"
      spellcheck="false"
    />
  </label>
</div>
<small>
  Укажите серверы из настроек провайдера. Пароль получат оба сервера, если не задать отдельный пароль для
  отправки.
</small>
{#if d.protocol === 'pop3'}<small role="status">
    POP3 загружает доступные входящие и оставляет их на сервере. Письма, отправленные из других
    приложений, не появятся. Для полной переписки выберите IMAP.
  </small>{/if}
<details class="fold">
  <summary>Логин и отдельный пароль SMTP</summary>
  <div class="advanced">
    <label>
      Логин, если отличается от адреса<input
        placeholder={d.address || 'Адрес почты'}
        autocomplete="off"
        bind:value={d.user}
      />
    </label>
    <label class="check">
      <input type="checkbox" class="checkbox" checked={separate} onchange={toggle} />Другой вход для SMTP
    </label>
    {#if separate}
      <label>Логин SMTP<input required autocomplete="off" bind:value={d.smtpUser} /></label>
      <label>
        Пароль SMTP<input type="password" required autocomplete="off" bind:value={d.smtpPassword} />
      </label>
    {/if}
  </div>
</details>
<label class="check">
  <input type="checkbox" class="checkbox" required bind:checked={d.archive} />Сохранять доступные письма
  в личном архиве. Ответы по продажам будут видны участникам соответствующей кампании.
</label>
<small>Проверим соединение без отправки письма. Подключайте отдельный ящик для продаж.</small>

<style>
  .servers,
  .advanced {
    display: grid;
    gap: 0.8rem;
    min-width: 0;
  }
  .servers {
    grid-template-columns: minmax(9rem, auto) minmax(0, 1fr);
  }
  label,
  input,
  select {
    min-width: 0;
  }
  .advanced {
    margin-block-start: 1rem;
  }
  summary {
    cursor: pointer;
    font-weight: 600;
  }
  @media (max-width: 520px) {
    .servers {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
