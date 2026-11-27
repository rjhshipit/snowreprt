import {startLeague} from './snow-league.js';
const host=document.getElementById('week-league');
if(host)startLeague(host,JSON.parse(document.getElementById('league-source').textContent));
