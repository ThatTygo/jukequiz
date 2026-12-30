import './storage.ts'; // als eerste: andere modules lezen localStorage al bij het laden
import { mount } from 'svelte';
import App from './App.svelte';
import './style.css';
import { initStyle } from './theme.ts';

initStyle();

mount(App, { target: document.getElementById('app')! });
