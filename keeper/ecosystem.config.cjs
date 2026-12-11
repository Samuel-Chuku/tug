// pm2 config for the server. The keeper reads ../.env.local.
module.exports = {
  apps: [{
    name: 'tug-keeper',
    cwd: __dirname,
    script: 'src/main.ts',
    interpreter: process.execPath,
    interpreter_args: '--env-file=../.env.local',
    autorestart: true,
    exp_backoff_restart_delay: 1000,
    max_memory_restart: '700M',
    kill_timeout: 30000,
    merge_logs: true,
  }],
};
