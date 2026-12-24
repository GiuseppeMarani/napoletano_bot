module.exports = {
  apps: [
    {
      name: 'napoletano_bot',
      script: 'src/index.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      windowsHide: true,
      max_memory_restart: '1500M',
      env: {
        NODE_ENV: 'production',
        TZ: 'Europe/Rome',
        NODE_OPTIONS: '--max-old-space-size=1024',
      },
    },
  ],
};
