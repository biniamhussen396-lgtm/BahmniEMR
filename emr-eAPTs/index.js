'use strict'

const express = require('express')
const medUtils = require('openhim-mediator-utils')
const winston = require('winston')
const dotenv = require('dotenv')
const path = require('path')


//Resolve the directory of .env file
dotenv.config({ path: path.resolve(__dirname, '.env') })

// Logging setup
winston.remove(winston.transports.Console)
winston.add(new winston.transports.Console({ level: 'info', timestamp: true, colorize: true }))

// Config
let config = {} // this will vary depending on whats set in openhim-core


//If on test environment fetch from ./config/test else fetch from ./config/config
const apiConf = process.env.NODE_ENV === 'test' ? require('./config/test') : require('./config/config')

const mediatorConfig = require('./config/mediator')

const { response } = require('express');

//Fetch port from endpoint configuration (3006)
let port = process.env.NODE_ENV === 'test' ? 7001 : mediatorConfig.endpoints[0].port
/**
* setupApp - configures the http server for this mediator
*
* @return {express.App} the configured http server
*/
function setupApp() {
        const app = express()
        app.use(express.json())
        app.use((req, res, next) => {
                res.header('Access-Control-Allow-Origin', '*')
                res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
                res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
                if (req.method === 'OPTIONS') return res.sendStatus(200)
                next()
        })
        app.use('/', require("./routes"))
        app.use('/dagu', require("./routes/daguIntegration"))

        // Suppress favicon 404
        app.get('/favicon.ico', (req, res) => {
                const faviconPath = path.join(__dirname, 'eapts-ui', 'favicon.ico')
                res.sendFile(faviconPath, (err) => { if (err) res.status(204).end() })
        })

        // Serve eAPTs config UI static files
        const eaptsUiPath = path.join(__dirname, 'eapts-ui')

        // Mount mediator routes under /eapts prefix (for proxy access)
        const eaptsRouter = require('./routes')
        app.use('/eapts', eaptsRouter)

        // SPA static files and catch-all (must be AFTER the API routes above)
        app.use('/eapts', function noCache(req, res, next) {
                res.header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
                res.header('Pragma', 'no-cache')
                next()
        }, express.static(eaptsUiPath))
        app.get('/eapts', (req, res) => {
                res.sendFile(path.join(eaptsUiPath, 'index.html'))
        })
        app.get('/eapts/*', (req, res) => {
                if (req.path.indexOf('.') !== -1) {
                        return res.status(404).end()
                }
                res.sendFile(path.join(eaptsUiPath, 'index.html'))
        })

        return app
}

/**
* start - starts the mediator
*
* @param {Function} callback a node style callback that is called once the
* server is started
*/
function start(callback) {
        if (apiConf.api.trustSelfSigned) { process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0' }

        if (apiConf.register) {
                medUtils.registerMediator(apiConf.api, mediatorConfig, (err) => {
                        if (err) {
                                winston.error('Failed to register this mediator, check your config')
                                winston.error(err.stack)
                                process.exit(1)
                        }
                        apiConf.api.urn = mediatorConfig.urn
                        medUtils.fetchConfig(apiConf.api, (err, newConfig) => {
                                winston.info('Received initial config:')
                                winston.info(JSON.stringify(newConfig))
                                config = newConfig
                                if (err) {
                                        winston.error('Failed to fetch initial config')
                                        winston.error(err.stack)
                                        process.exit(1)
                                } else {
                                        winston.info('Successfully registered mediator!')
                                        let app = setupApp()
                                        const server = app.listen(port, () => {
                                                if (apiConf.heartbeat) {
                                                        let configEmitter = medUtils.activateHeartbeat(apiConf.api)
                                                        configEmitter.on('config', (newConfig) => {
                                                                winston.info('Received updated config:')
                                                                winston.info(JSON.stringify(newConfig))
                                                                // set new config for mediator
                                                                config = newConfig

                                                                // we can act on the new config received from the OpenHIM here
                                                                winston.info(config)
                                                        })
                                                }
                                                callback(server)
                                        })
                                }
                        })
                })
        } else {
                // default to config from mediator registration
                config = mediatorConfig.config
                let app = setupApp()
                const server = app.listen(port, () => callback(server))
        }
}
exports.start = start

if (!module.parent) {
        // if this script is run directly, start the server
        start(() => winston.info(`Listening on ${port}...`))

}

