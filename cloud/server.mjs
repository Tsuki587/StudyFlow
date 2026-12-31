import { database } from './db.mjs'
import { service } from './api.mjs'

// FC 自定义 Web 运行时的监听端口与控制台保持一致。
service(database(), process.env, fetch).listen(9000, '0.0.0.0')
