import yargs from 'yargs'
import fs from 'fs'
import crypto from 'crypto'
import {
    Address,
    GameData,
    toHex,
    toVal,
} from './src/common.js'
import {
    aliasIndexedNodes,
    aliasNodeKeys,
    dropNodes,
    maskNodes,
    parseExtractionNode,
    promoteNodes,
} from './src/extract.js'
import {
    applyChange,
} from './src/change.js'
import {
    toPPF,
} from './src/ppf.js'

// An EXTRACTION file describes a structured template of modifiable or readable elements in the BINARY
// An EXTRACTION file can be used to produce an unmodified (i.e., vanilla) PATCH file as a template for further modifications
// A CHANGE file describes an ordered list of operations intended to alter a given PATCH file, the possible operations are:
//  - MERGE: Directly overwrite one or more mapped values in the PATCH file, in accordance with the mappings already provided
//  - EXTEND: Defines a new mapping and provides its own data and metadata to facilitate it
//  - EVALUATE: An operation that reads from and writes to the PATCH file via a set of simple instructions
// One or more CHANGE files can be applied to a given PATCH file in succession to alter it
// An altered PATCH file can be combined with the original EXTRACTION file to produce a PPF
// A PPF file can be used along with a PPF tool to produce a modified BINARY

// CHANGE file
//  - authors
//  - description
//  - changes (MERGE | EXTEND | EVALUATE)[]

// MERGE
// changeType: merge
// merge: ... data

// EXTEND
// changeType: extend
// extend: ... data + metadata

// EVALUATE
// changeType: evaluate
// evaluate:
//   evaluationOrder: ...
//   evaluations: ...

// An ALIAS file provides ...

const argv = yargs(process.argv.slice(2))
    .command({ // extract
        command: 'extract',
        describe: 'Extract data from a PS1 SOTN binary',
        builder: (yargs) => {
            return yargs
            .option('bin', {
                alias: 'b',
                describe: 'Binary file to extract data from',
                type: 'string',
                normalize: true,
            })
            .option('extraction', {
                alias: 'e',
                describe: 'Path to the extraction file to create',
                type: 'string',
                normalize: true,
            })
            .option('template', {
                alias: 't',
                describe: 'JSON file describing the extraction template',
                type: 'string',
                normalize: true,
            })
            .demandOption(['bin', 'template', 'extraction'])
        },
        handler: (argv) => {
            const binFile = fs.openSync(argv.bin, 'r')
            const binFileSize = fs.fstatSync(binFile).size
            const buffer = new Uint8Array(binFileSize)
            fs.readSync(binFile, buffer, 0, binFileSize)
            fs.closeSync(binFile)
            const digest = crypto.createHash('sha256').update(buffer).digest()
            console.log('Digest of disc image', digest.toString('hex'))
            const bin = new GameData(buffer)
            let extractionTemplate = JSON.parse(fs.readFileSync(argv.template, 'utf8'))
            const extractionData = parseExtractionNode(bin, extractionTemplate, 0)
            fs.writeFileSync(argv.extraction, JSON.stringify(extractionData, null, 4));
        }
    })
    .command({ // alter
        command: 'alter',
        describe: 'Alter a source JSON file',
        builder: (yargs) => {
            return yargs
            .option('aliases', {
                alias: 'a',
                describe: 'Path to the aliases file for renaming properties and adding aliases to arrays',
                type: 'string',
                normalize: true,
            })
            .option('drops', {
                alias: 'd',
                describe: 'Names to match for dropping nodes',
                type: 'array',
            })
            .option('mask', {
                alias: 'm',
                describe: 'Name to match for masking nodes',
                type: 'string',
            })
            .option('promote', {
                alias: 'p',
                describe: 'Name to match for promoting nodes',
                type: 'string',
            })
            .option('source', {
                alias: 's',
                describe: 'Path to the source file to alter',
                type: 'string',
                normalize: true,
            })
            .option('target', {
                alias: 't',
                describe: 'Path to the target file to create',
                type: 'string',
                normalize: true,
            })
            .demandOption(['source', 'target'])
        },
        handler: (argv) => {
            let sourceData = JSON.parse(fs.readFileSync(argv.source, 'utf8'))
            let targetData = sourceData
            if (argv.mask != null) {
                targetData = maskNodes(targetData, argv.mask)
            }
            if (argv.drops != null) {
                targetData = dropNodes(targetData, argv.drops)
            }
            if (argv.promote != null) {
                targetData = promoteNodes(targetData, argv.promote)
            }
            if (argv.aliases != null) {
                let aliasesData = JSON.parse(fs.readFileSync(argv.aliases, 'utf8'))
                targetData = aliasIndexedNodes(targetData, aliasesData)
                targetData = aliasNodeKeys(targetData, aliasesData)
            }
            fs.writeFileSync(argv.target, JSON.stringify(targetData, null, 4));
        }
    })
    .command({ // WIP: change
        command: 'change',
        describe: 'Build a change file',
        builder: (yargs) => {
            return yargs
            // Debug logging
            .option('pokes', {
                // --p 0x04081F20=0x28420100
                // --p 0x04081F7C=0x0010
                // --p 0x0408255C=0x0001
                alias: 'p',
                describe: 'pokes',
                type: 'array',
            })
            .middleware([(argv, yargs) => {
                console.log('MIDDLEWARE')
                if ('debug' in argv) {
                    console.log('DEBUG')
                }
            }])
        },
        handler: (argv) => {
            console.log(argv)
        }
    })
    .command({ // patch
        command: 'patch',
        describe: 'Apply a changes file to a patch file',
        builder: (yargs) => {
            return yargs
            .option('changes', {
                alias: 'c',
                describe: 'Path to the changes file to apply',
                type: 'string',
                normalize: true,
            })
            .option('patch', {
                alias: 'p',
                describe: 'Path to the patch file',
                type: 'string',
                normalize: true,
            })
            .demandOption(['changes', 'patch'])
        },
        handler: (argv) => {
            let patchData = JSON.parse(fs.readFileSync(argv.patch, 'utf8'))
            let changesData = JSON.parse(fs.readFileSync(argv.changes, 'utf8'))
            for (const changeData of changesData.changes) {
                applyChange(patchData, changeData)
            }
            fs.writeFileSync(argv.patch, JSON.stringify(patchData, null, 4));
        }
    })
    .command({ // ppf
        command: 'ppf',
        describe: 'Generate a PPF file from a patch file',
        builder: (yargs) => {
            return yargs
            .option('patch', {
                alias: 'p',
                describe: 'JSON file describing the patch data',
                type: 'string',
                normalize: true,
            })
            .option('target', {
                alias: 't',
                describe: 'Path to the target PPF file to create',
                type: 'string',
                normalize: true,
            })
            .option('description', {
                alias: 'd',
                describe: 'Description to place in the header of the PPF file (only the first 50 characters will be written)',
                type: 'string',
                default: 'BIN-Patcher',
            })
            .demandOption(['patch', 'target'])
        },
        handler: (argv) => {
            let patchData = JSON.parse(fs.readFileSync(argv.patch, 'utf8'))
            const ppfData = toPPF(patchData, argv.description)
            fs.writeFileSync(argv.target, ppfData);
        }
    })
    .command({ // address
        command: 'address',
        describe: 'Convert a DISC address to a GAMEDATA address and vice versa',
        builder: (yargs) => {
            return yargs
            .option('type', {
                alias: 't',
                describe: 'Type of address, GAMEDATA is contiguous, DISC is broken up by sectors',
                choices: [ 'DISC', 'GAMEDATA'],
            })
            .option('address', {
                alias: 'a',
                describe: 'Address value',
                type: 'number',
            })
            .option('offset', {
                alias: 'o',
                describe: 'Offset applied to the address value AFTER normalizing it to a GAMEDATA address',
                type: 'number',
                default: 0,
            })
            .demandOption(['type', 'address'])
        },
        handler: (argv) => {
            const address = new Address(argv.type, argv.address, argv.offset)
            console.log(address.valueOf())
        }
    })
    .command({ // search
        command: 'search',
        describe: 'Search for data on a PS1 binary',
        builder: (yargs) => {
            return yargs
            .option('bin', {
                alias: 'b',
                describe: 'Binary file to extract data from',
                type: 'string',
                normalize: true,
            })
            .option('hex', {
                alias: 'h',
                describe: 'Byte-string to search for',
                type: 'string',
            })
            .option('start', {
                alias: 's',
                describe: 'Starting index in GAMEDATA',
                type: 'number',
            })
            .option('length', {
                alias: 'l',
                describe: 'Number of bytes in GAMEDATA to search',
                type: 'number',
            })
            .option('aligned', {
                alias: 'a',
                describe: 'Whether to align on 4-byte boundaries',
                type: 'boolean',
            })
            .option('context', {
                alias: 'c',
                describe: 'How many bytes of context to display after every match',
                type: 'number',
            })
            .demandOption(['bin', 'hex'])
        },
        handler: (argv) => {
            const binFile = fs.openSync(argv.bin, 'r')
            const binFileSize = fs.fstatSync(binFile).size
            const buffer = Buffer.alloc(binFileSize)
            fs.readSync(binFile, buffer, 0, binFileSize)
            fs.closeSync(binFile)
            const digest = crypto.createHash('sha256').update(buffer).digest()
            console.log('Digest of disc image', digest.toString('hex'))
            const bin = new GameData(buffer, toVal(argv.start))
            const bytes = argv.hex.split(' ').map((hexString) => { return Number.parseInt(hexString, 16)})
            const stepSize = (argv.aligned) ? 4 : 1
            for (let offset = 0; offset < argv.length; offset += stepSize) {
                bin.set(argv.start + offset)
                let matchInd = true
                for (let matchCount = 0; matchCount < bytes.length; matchCount++) {
                    const byte = bin.read('u8')
                    if (byte != bytes[matchCount])  {
                        matchInd = false
                        break
                    }
                }
                if (matchInd) {
                    const address = new Address('GAMEDATA', argv.start, offset)
                    const contextBytes = []
                    for (let contextIndex = 0; contextIndex < argv.context; contextIndex++) {
                        contextBytes.push(toHex(bin.read('u8'), 2))
                    }
                    console.log('game:', toHex(address.gameDataAddress, 8), 'disc:', toHex(address.toDiscAddress(), 8), contextBytes)
                }
            }
        }
    })
    .command({ // writes
        command: 'writes',
        describe: 'Outputs the writes found in a PPF file',
        builder: (yargs) => {
            return yargs
            .option('ppf', {
                alias: 'p',
                describe: 'PPF file to extract data from',
                type: 'string',
                normalize: true,
            })
            .demandOption(['ppf'])
        },
        handler: (argv) => {
            const ppfFile = fs.openSync(argv.ppf, 'r')
            const ppfFileSize = fs.fstatSync(ppfFile).size
            const buffer = Buffer.alloc(ppfFileSize)
            fs.readSync(ppfFile, buffer, 0, ppfFileSize)
            fs.closeSync(ppfFile)
            // console.log(buffer)
            let cursor = 5 + 1 + 50 + 4
            while ((cursor + 9) <= buffer.length) {
                const address = buffer.readUInt32LE(cursor)
                cursor += 8
                const length = buffer.readUInt8(cursor)
                cursor += 1
                const bytes = []
                for (let i = 0; i < length; i++) {
                    const byte = buffer.readUInt8(cursor)
                    cursor += 1
                    bytes.push(byte)
                }
                const bytesStr = bytes.map((byte) => {
                    return byte.toString(16)
                }).join(' ')
                console.log(`write: ${address.toString(16)} (${length}) ${bytesStr}`)
            }
        }
    })
    .demandCommand(1)
    .help()
    .parse()