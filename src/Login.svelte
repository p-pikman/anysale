<script>
  import { api } from './data'
  import { ArrowRight, ArrowLeft, Mail, KeyRound, Check } from '@lucide/svelte'
  const art = '/tag.svg'
  import { onDestroy } from 'svelte'
  let { ready } = $props()
  let preview = $state(false)
  let email = $state(''),
    code = $state(''),
    step = $state(1),
    busy = $state(false),
    error = $state(''),
    wait = $state(0)
  const timer = setInterval(() => {
    if (wait > 0) wait--
  }, 1000)
  onDestroy(() => clearInterval(timer))
  async function submit(resend = false) {
    if (busy) return
    busy = true
    error = ''
    try {
      if (step === 1 || resend) {
        preview = (await api('auth/code', { email })).preview
        step = 2
        wait = 60
        code = ''
      } else {
        await api('auth/login', { email, code })
        await ready()
      }
    } catch (e) {
      error = e.message
    } finally {
      busy = false
    }
  }
</script>

<main class="login">
  <aside class="art-panel">
    <div class="art-bg"></div>
    <div class="brand"><img class="brand-symbol" src="/tag.svg" alt="" />anysale</div>
    <img alt="anysale" src={art} />
    <section>
      <h1>У каждой вещи<br />есть свой покупатель</h1>
      <p>Соберите коллекцию, выберите стратегию и ведите продажи вместе с семьёй.</p>
    </section>
  </aside>
  <div class="login-area">
    <form
      onsubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {#if step === 2}<button
          type="button"
          class="linkish"
          onclick={() => {
            step = 1
            error = ''
          }}
        >
          <ArrowLeft size={17} />Изменить почту
        </button>{/if}
      <h2>{step === 1 ? 'Вход в кабинет' : preview ? 'Откройте терминал' : 'Проверьте почту'}</h2>
      <p>
        {step === 1
          ? 'Введите email, которому открыт доступ.'
          : preview
            ? 'В локальном режиме код отображается в терминале сервера. Он действует 10 минут.'
            : 'Отправили шестизначный код на ' + email + '. Он действует 10 минут.'}
      </p>
      {#if step === 1}
        <label>
          Электронная почта
          <div class="field-icon">
            <Mail size={19} /><input
              type="email"
              placeholder="name@example.com"
              autocomplete="email"
              bind:value={email}
              required
            />
          </div>
        </label>
      {:else}
        <label>
          {preview ? 'Код из терминала' : 'Код из письма'}
          <div class="field-icon">
            <KeyRound size={19} /><input
              type="text"
              inputmode="numeric"
              pattern={'[0-9]{6}'}
              maxlength="6"
              placeholder="000000"
              autocomplete="one-time-code"
              bind:value={code}
              required
            />
          </div>
        </label>
      {/if}
      {#if error}<p class="error">{error}</p>{/if}
      <button class="btn btn-primary big" disabled={busy}>
        {#if busy}<span class="loading loading-spinner"></span>{/if}{step === 1
          ? 'Получить код'
          : 'Войти'}<ArrowRight size={19} />
      </button>
      {#if step === 2}<button
          type="button"
          class="linkish"
          onclick={() => submit(true)}
          disabled={busy || wait}
        >
          Отправить повторно {wait ? 'через ' + wait + ' с' : ''}
        </button>{/if}
    </form>
  </div>
</main>
