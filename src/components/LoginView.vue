<script setup>
import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { auth, openExternal } from '../jira.js'
import { BASE } from '../links.js'

const email = ref('')
const token = ref('')
const error = ref('')
const busy = ref(false)

async function submit() {
  busy.value = true
  error.value = ''
  try {
    await invoke('login', { email: email.value, token: token.value })
    auth.email = email.value.trim()
    auth.expired = false
    token.value = ''
  } catch (e) {
    error.value = e === 'unauthorized' ? 'Email or token is wrong.' : String(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="login" data-tauri-drag-region>
    <form @submit.prevent="submit">
      <h1>bjir</h1>
      <p class="muted">Signs in to {{ BASE.replace('https://', '') }} with an API token.</p>
      <p v-if="auth.expired" class="error">Your token was rejected. It may have expired.</p>
      <label>Email <input v-model="email" type="email" autocomplete="username" required /></label>
      <label>API token <input v-model="token" type="password" required /></label>
      <button class="primary" :disabled="busy">{{ busy ? 'Checking…' : 'Sign in' }}</button>
      <p v-if="error" class="error">{{ error }}</p>
      <p class="muted small">
        The token is kept in a file on this Mac that only your user account can read.
        <a href="#" @click.prevent="openExternal('https://id.atlassian.com/manage-profile/security/api-tokens', true)">
          Create a token</a>
      </p>
    </form>
  </div>
</template>
