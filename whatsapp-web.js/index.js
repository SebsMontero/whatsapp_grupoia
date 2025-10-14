'use strict';

const Constants = require('./src/util/Constants');

module.exports = {
    Client: require('./src/Client'),
    
    version: require('./package.json').version,

    // Structures
    Chat: require('./src/structures/Chat'),
    PrivateChat: require('./src/structures/PrivateChat'),
    GroupChat: require('./src/structures/GroupChat'),
    Message: require('./src/structures/Message'),
    MessageMedia: require('./src/structures/MessageMedia'),
    Contact: require('./src/structures/Contact'),
    PrivateContact: require('./src/structures/PrivateContact'),
    BusinessContact: require('./src/structures/BusinessContact'),
    ClientInfo: require('./src/structures/ClientInfo'),
    Location: require('./src/structures/Location'),
    Poll: require('./src/structures/Poll'),
    ProductMetadata: require('./src/structures/ProductMetadata'),
    List: require('./src/structures/List'),
    Buttons: require('./src/structures/Buttons'),
    Broadcast: require('./src/structures/Broadcast'),
    
    // Auth Strategies
    NoAuth: require('./src/authStrategies/NoAuth'),
    LocalAuth: require('./src/authStrategies/LocalAuth'),
    RemoteAuth: require('./src/authStrategies/RemoteAuth'),
    
    ...Constants
};


// // Inicializar el cliente
// client.initialize();

// src/index.js
const { Client, LocalAuth } = require('whatsapp-web.js'); // Elimina el ;; doble
const qrcode = require('qrcode-terminal');
const { createJiraTicket, attachFileToJira } = require('./jira');
const path = require('path');
const { MessageMedia } = require('whatsapp-web.js');
const INACTIVITY_TIMEOUT_NORMAL = 150000; // 10 minutos para flujo normal
const INACTIVITY_TIMEOUT_SPECIAL = 900000; // 15 minutos para pasos especiales
const inactivityTimers = {}; // Almacena todos los timers
const { getInvoicesByClient, getContactByIdentification, getClientPortalLink, generatePaymentLink } = require('./alegraAPI');
const { estaEnFlujoAdmin } = require('./controladorMasivo');

function esAdmin(numero) {
    const adminNumbers = process.env.ADMIN_NUMBERS
        ? process.env.ADMIN_NUMBERS.split(",").map(n => n.trim())
        : [];
    return adminNumbers.includes(numero);
}

const { 
  procesarComandoFalla, 
  manejarIntentoTicket, 
  getEstadoFalla // ← SOLO esto
} = require('./controladorMasivo');

// Función para obtener mensaje de falla masiva dinámico
function getMensajeFallaMasiva(zona) {
  return "⚠️ *FALLA MASIVA REPORTADA*\n\n" +
    `Actualmente tenemos una falla reportada en *${zona}*.\n\n` +
    "No podemos procesar tickets de SOPORTE TÉCNICO para esta zona en este momento.\n\n" +
    "📋 *Opciones disponibles:*\n" +
    "• Intentar nuevamente más tarde\n" +
    "• Contactar soporte telefónico\n" +
    "• Usar otras opciones del menú principal\n\n" +
    "Lamentamos los inconvenientes.";
}

// Logs ANTES de crear el cliente
console.log('Iniciando bot de WhatsApp...');
console.log('Datos de sesión en: ./session_data');

// Cliente con sesión persistente
const client = new Client({
    authStrategy: new LocalAuth({ 
        clientId: 'grupoia',
        dataPath: './session_data'
    }),
    puppeteer: {
        headless: true, // Cambiar a false temporalmente para debug
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--disable-gpu'
        ],
        timeout: 60000
    },
    takeoverOnConflict: true,
    takeoverTimeoutMs: 10000,
});

// Event listeners en orden
client.on('loading_screen', (percent, message) => {
    console.log(`Cargando: ${percent}% - ${message}`);
});

client.on('qr', (qr) => {
    console.log('📲 Escanea este código QR con tu teléfono:');
    qrcode.generate(qr, { small: true });
});

client.on('authenticated', (session) => {
    console.log('Autenticado correctamente');
});

client.on('ready', () => {
    console.log('✅ Bot conectado y sesión activa.');
});

client.on('auth_failure', (msg) => {
    console.error('❌ Error de autenticación:', msg);
    console.log('🧹 Limpiando sesión corrupta...');
    
    // Limpiar datos de sesión corruptos
    const fs = require('fs');
    const sessionPaths = ['./session_data', './.wwebjs_auth', './.wwebjs_cache'];
    
    sessionPaths.forEach(sessionPath => {
        if (fs.existsSync(sessionPath)) {
            fs.rmSync(sessionPath, { recursive: true, force: true });
            console.log(`Eliminado: ${sessionPath}`);
        }
    });
    
    console.log('🔄 Reiniciando para generar nuevo QR...');
    setTimeout(() => {
        client.initialize();
    }, 2000);
});

client.on('remote_session_saved', () => {
    console.log('Sesión remota guardada');
});

client.on('disconnected', (reason) => {
    console.warn('Cliente desconectado:', reason);
    
    if (reason === 'LOGOUT' || reason === 'CONFLICT' || reason === 'UNLAUNCHED') {
        console.log('Sesión cerrada desde el teléfono, limpiando datos...');
        
        // Función para limpiar con reintentos
        const cleanupSession = async () => {
            try {
                // Primero destruir el cliente completamente
                await client.destroy();
                
                // Esperar un poco para que se liberen los archivos
                await new Promise(resolve => setTimeout(resolve, 3000));
                
                // Limpiar sesión con reintentos
                const fs = require('fs');
                const sessionPaths = ['./session_data', './.wwebjs_auth', './.wwebjs_cache'];
                
                for (const sessionPath of sessionPaths) {
                    if (fs.existsSync(sessionPath)) {
                        let attempts = 0;
                        const maxAttempts = 5;
                        
                        while (attempts < maxAttempts) {
                            try {
                                fs.rmSync(sessionPath, { recursive: true, force: true });
                                console.log(`Eliminado: ${sessionPath}`);
                                break;
                            } catch (error) {
                                attempts++;
                                if (attempts >= maxAttempts) {
                                    console.warn(`No se pudo eliminar ${sessionPath} después de ${maxAttempts} intentos`);
                                } else {
                                    console.log(`Reintentando eliminar ${sessionPath} (intento ${attempts}/${maxAttempts})...`);
                                    await new Promise(resolve => setTimeout(resolve, 2000));
                                }
                            }
                        }
                    }
                }
                
                // Reiniciar para mostrar QR
                console.log('Generando nuevo QR...');
                client.initialize();
                
            } catch (error) {
                console.error('Error durante la limpieza:', error);
                console.log('Por favor, cierra el proceso y ejecuta manualmente:');
                console.log('1. taskkill /F /IM node.exe');
                console.log('2. taskkill /F /IM chrome.exe'); 
                console.log('3. Elimina manualmente la carpeta session_data');
                process.exit(1);
            }
        };
        
        cleanupSession();
    }
});

client.on('disconnected', (reason) => {
    console.warn('⚠️ Cliente desconectado:', reason);
    if (reason !== 'LOGOUT') {
        setTimeout(() => {
            console.log('🔄 Intentando reconectar...');
            client.initialize();
        }, 5000);
    }
});

client.on('error', (error) => {
    console.error('❌ Error del cliente:', error);
});


// Estado de la conversación por usuario
const userState = {};

// Contadores de tickets por día
const ticketCounters = {
    ST: 0, // Servicio Técnico
    TR: 0, // Traslado de Redes
    CC: 0, // Cambio de Contraseña
    PG: 0, // Pagos
    lastDate: null, // Última fecha registrada
};

// Obtener la ruta relativa al archivo QR
const qrRelativePath = path.join(__dirname, '..', 'whatsapp-web.js-main','assets', 'img', 'CtaAhorros.jpg');

function resetInactivityTimer(user) {
    // Limpiar timer existente
    if (inactivityTimers[user]) {
        clearTimeout(inactivityTimers[user]);
    }

    // Definir pasos especiales con timeout extendido
    const specialSteps = [
        'registro_pago_comprobante',
        'instalacion_rural_ubicacion'
    ];

    // Seleccionar timeout según el paso actual
    const timeoutDuration = specialSteps.includes(userState[user]?.step) 
        ? INACTIVITY_TIMEOUT_SPECIAL 
        : INACTIVITY_TIMEOUT_NORMAL;

    // Configurar nuevo timer (excepto para menú principal)
    if (userState[user]?.step !== 'main_menu') {
        inactivityTimers[user] = setTimeout(() => {
            if (userState[user]) {
                client.sendMessage(user, "⚡ Volviendo al menú principal por inactividad");
                showMainMenu(user);
            }
        }, timeoutDuration);
    }
}

async function enviarCuentaConQR(user) {
    try {
        const zona = cuentasPago[userState[user].data.zona];
        
        // Enviar mensaje con los datos de la cuenta primero
        await client.sendMessage(user, `*${zona.nombre}*\nCuenta: ${zona.cuenta}`);
        
        // Intentar enviar el QR con manejo robusto de errores
        try {
            const media = MessageMedia.fromFilePath(zona.qrPath);
            await client.sendMessage(user, media, {
                caption: 'Escanea este código QR para realizar tu pago'
            });
        } catch (mediaError) {
            console.error('Error al cargar imagen QR:', mediaError);
            
            // Fallback: enviar solo el texto sin imagen
            await client.sendMessage(user, 
                '⚠️ No pude enviar el código QR en este momento.\n' +
                'Por favor, usa los datos de la cuenta mostrados arriba para realizar tu pago.'
            );
        }
        
        // Instrucciones adicionales
        await client.sendMessage(user,
            'Por favor realiza el pago y luego selecciona *Registrar pago* para notificarnos.');
            
    } catch (error) {
        console.error('Error en enviarCuentaConQR:', error);
        
        // Mensaje de fallback completo
        const zona = cuentasPago[userState[user].data.zona];
        await client.sendMessage(user,
            `*${zona.nombre}*\n` +
            `Cuenta: ${zona.cuenta}\n\n` +
            '⚠️ Hubo un problema técnico. Por favor contacta a soporte si necesitas el código QR.');
    }
}

// Datos de cuentas de pago por zona (deberías completar con la información real)
// Datos de cuentas de pago por zona
const cuentasPago = {
    '1': {
        nombre: 'ATACO',
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    },
    '2': {
        nombre: 'RIOBLANCO',
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    },
    '3': {
        nombre: 'PLANADAS',
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    },
    '4': {
        nombre: 'CHAPARRAL',
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    },
    '5': {
        nombre: 'ORTEGA',
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    },
    '6': {
        nombre: 'COYAIMA', 
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    },
    '7': {
        nombre: 'ESPINAL',
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    },
    '8': {
        nombre: 'IBAGUÉ',
        cuenta: 'Por definir - Contactar soporte',
        qrPath: qrRelativePath
    }
};

// Función para generar un ticket único
function generateTicket(prefix) {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, '0'); // Día (2 dígitos)
    const month = String(now.getMonth() + 1).padStart(2, '0'); // Mes (2 dígitos)
    const year = now.getFullYear(); // Año (4 dígitos)
    const dateKey = `${day}${month}${year}`;

    // Reiniciar contadores si es un nuevo día
    if (ticketCounters.lastDate !== dateKey) {
        ticketCounters.ST = 0;
        ticketCounters.TR = 0;
        ticketCounters.CC = 0;
        ticketCounters.PG = 0; // Nuevo contador para Pagos
        ticketCounters.lastDate = dateKey;
    }

    // Verificar si el prefijo es válido (incluyendo 'PG')
    const validPrefixes = ['ST', 'TR', 'CC', 'PG', 'VU', 'VR']; // Todos los prefijos posibles
    if (!validPrefixes.includes(prefix)) {
        throw new Error(`Prefijo de ticket no válido: ${prefix}`);
    }

    // Crear el contador si no existe (por seguridad)
    if (!ticketCounters[prefix]) {
        ticketCounters[prefix] = 0;
    }

    // Incrementar el contador correspondiente
    ticketCounters[prefix] += 1;

    // Formatear el número de solicitud con 3 dígitos
    const requestNumber = String(ticketCounters[prefix]).padStart(3, '0');

    // Generar el ticket
    return `${prefix}${dateKey}${requestNumber}`;
}

function showMainMenu(user) {
    // Limpiar timer de inactividad
    if (inactivityTimers[user]) {
        clearTimeout(inactivityTimers[user]);
        delete inactivityTimers[user];
    }

    // Resetear estado del usuario
    userState[user] = {
        step: 'main_menu',
        data: {}
    };

    const menu = `
¡Hola! 👋 Soy Sara, tu chatbot de atención de GRUPOIA.
Estoy aquí para ayudarte de forma rápida y eficiente con cualquier consulta o gestión que necesites. ¿En qué puedo asistirte hoy?

1 Quiero adquirir un nuevo servicio 🛜
2 Servicios técnicos 👷‍♂️
3 Cambio de contraseña 🔑
4 Cuentas y Reportes de Pago 😃

*Si quieres regresar al menú principal, solamente debes enviar la palabra menu*

*Recuerda. Nuestro horario de atención es de Lunes a Viernes (8:00 AM - 12:00 PM y de 2:00 PM - 5:30 PM) y Sábado (8:00 AM - 12:00 PM). Domingos y festivos no hay atención a público*

Envía el número de la opción que necesitas.`;

    client.sendMessage(user, menu)
        .catch(error => console.error(`Error al enviar menú a ${user}:`, error));
}

function showPagosMenu(user) {
    resetInactivityTimer(user);

    const menu = `
Selecciona una opción de pagos:

0 Menú principal
1 Consultar factura y pagar por PSE
2 Pago por corresponsal bancario

Responde con el número de la opción que necesitas.`;

    userState[user].step = 'pagos_menu';
    client.sendMessage(user, menu)
        .catch(error => console.error(`Error al enviar menú de pagos a ${user}:`, error));
}

function formatCurrencyCOP(amount) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(amount);
}

function iniciarConsultaFactura(user) {
    const menuTipoDoc = `
📋 *CONSULTA DE FACTURA*

Primero, selecciona tu tipo de identificación:

1 Cédula de Ciudadanía
2 Cédula de Extranjería
3 NIT
4 Pasaporte

Responde con el número correspondiente.`;

    userState[user] = {
        step: 'solicitar_tipo_documento'
    };
    
    client.sendMessage(user, menuTipoDoc);
}

function handleTipoDocumento(user, opcion) {
    const tiposDoc = {
        '1': 'Cédula de Ciudadanía',
        '2': 'Cédula de Extranjería', 
        '3': 'NIT',
        '4': 'Pasaporte'
    };
    
    if (!tiposDoc[opcion]) {
        client.sendMessage(user, '❌ Opción inválida. Responde con 1, 2, 3 o 4.');
        return;
    }
    
    userState[user].tipoDocumento = tiposDoc[opcion];
    userState[user].step = 'solicitar_numero_documento';
    
    client.sendMessage(user, `📝 Ingresa tu número de ${tiposDoc[opcion]}:`);
}

// function handleSeleccionFactura(user, opcion) {
//     const facturas = userState[user].facturasPendientes;
//     const index = parseInt(opcion) - 1;
    
//     if (isNaN(index) || index < 0 || index >= facturas.length) {
//         client.sendMessage(user, `❌ Opción inválida. Responde con un número entre 1 y ${facturas.length}.`);
//         return;
//     }
    
//     const facturaSeleccionada = facturas[index];
    
//     const mensajeConfirmacion = `
// ✅ *FACTURA SELECCIONADA*

// 🔢 *Número:* ${facturaSeleccionada.numberTemplate.fullNumber}
// 💰 *Valor a Pagar:* ${formatCurrencyCOP(facturaSeleccionada.total)}
// 📅 *Vencimiento:* ${new Date(facturaSeleccionada.dueDate).toLocaleDateString('es-CO')}

// ¿Deseas pagar esta factura por PSE?

// 1. ✅ Sí, pagar ahora por PSE
// 2. ❌ No, volver al menú principal

// Responde con 1 o 2.`;
    
//     userState[user].step = 'confirmar_pago_pse';
//     userState[user].facturaData = facturaSeleccionada;
    
//     client.sendMessage(user, mensajeConfirmacion);
// }

async function handleSeleccionFactura(user, input) {
    try {
        console.log('Debug: handleSeleccionFactura recibió input:', { user, input, type: typeof input });

        let opcionTexto;
        
        // Manejar diferentes tipos de input
        if (typeof input === 'string') {
            opcionTexto = input.trim();
        } else if (input && typeof input.body === 'string') {
            opcionTexto = input.body.trim();
        } else {
            console.error('Formato de input no soportado:', input);
            await client.sendMessage(user, '❌ Error: formato de mensaje no válido.');
            return;
        }

        const opcion = parseInt(opcionTexto);
        const facturas = userState[user].facturasPendientes;

        if (!facturas || facturas.length === 0) {
            await client.sendMessage(user, '❌ No se encontraron facturas pendientes.');
            userState[user] = {};
            showMainMenu(user);
            return;
        }

        console.log('Procesando opción:', opcion, 'de', facturas.length, 'facturas');

        // Validar que la opción sea un número válido
        if (isNaN(opcion)) {
            await client.sendMessage(user, '❌ Por favor, ingresa un número válido.');
            return;
        }

        // Pago parcial
        if (opcion === facturas.length + 1) {
            const linkPago = "https://checkout.wompi.co/l/X9VH2G";
            await client.sendMessage(user, 
                `💳 *LINK DE PAGO PARCIAL* 🔗\n\n` +
                `Puedes pagar cualquier monto parcial de tus facturas.\n\n` +
                `🔗 ${linkPago}\n\n` +
                `_Haz clic en el link para realizar tu pago._`
            );
            userState[user] = {};
            showMainMenu(user);
        }
        // Pago completo de factura específica
        else if (opcion >= 1 && opcion <= facturas.length) {
            const facturaSeleccionada = facturas[opcion - 1];
            const linkPago = `https://pagos.grupoia.com/pse?factura=${facturaSeleccionada.numberTemplate?.fullNumber || facturaSeleccionada.number}`;
            
            await client.sendMessage(user, 
                `💳 *LINK DE PAGO COMPLETO* 🔗\n\n` +
                `🔢 Factura: ${facturaSeleccionada.numberTemplate?.fullNumber || facturaSeleccionada.number}\n` +
                `💰 Valor: ${formatCurrencyCOP(facturaSeleccionada.total)}\n\n` +
                `🔗 ${linkPago}\n\n` +
                `_Haz clic en el link para pagar la factura completa._`
            );
            userState[user] = {};
            showMainMenu(user);
        }
        // Opción inválida
        else {
            await client.sendMessage(user, `❌ Opción no válida. Responde con un número entre 1 y ${facturas.length + 1}.`);
        }
    } catch (error) {
        console.error('Error en handleSeleccionFactura:', error);
        await client.sendMessage(user, '❌ Ocurrió un error al procesar tu selección.');
        userState[user] = {};
        showMainMenu(user);
    }
}

// async function mostrarDatosFacturaReal(user) {
//     try {
//         // Obtener el número de documento del estado del usuario
//         const numeroDoc = userState[user].numeroDocumento;
        
//         // Consultar facturas en Alegra
//         const facturas = await getInvoicesByClient(numeroDoc, 'open');
        
//         if (!facturas || facturas.length === 0) {
//             await client.sendMessage(user, '❌ No se encontraron facturas pendientes para tu identificación.');
//             userState[user] = {};
//             showMainMenu(user);
//             return;
//         }
        
//         // Crear mensaje con TODAS las facturas
//         let mensajeFacturas = `📋 *FACTURAS PENDIENTES ENCONTRADAS* ✅\n\n`;
//         mensajeFacturas += `👤 *Cliente:* ${facturas[0].client.name}\n`;
//         mensajeFacturas += `📇 *Identificación:* ${facturas[0].client.identification}\n\n`;
        
//         // Agregar cada factura al mensaje
//         facturas.forEach((factura, index) => {
//             mensajeFacturas += `🔢 *Factura ${index + 1}:* ${factura.numberTemplate.fullNumber}\n`;
//             mensajeFacturas += `💰 *Valor:* ${formatCurrencyCOP(factura.total)}\n`;
//             mensajeFacturas += `📅 *Vencimiento:* ${new Date(factura.dueDate).toLocaleDateString('es-CO')}\n`;
//             mensajeFacturas += `---\n`;
//         });
        
//         mensajeFacturas += `\n¿Qué factura deseas pagar por PSE?\n\n`;
        
//         // Agregar opciones numeradas para cada factura
//         facturas.forEach((factura, index) => {
//             mensajeFacturas += `${index + 1}. Pagar ${factura.numberTemplate.fullNumber} - ${formatCurrencyCOP(factura.total)}\n`;
//         });
        
//         mensajeFacturas += `\nResponde con el número de la factura que deseas pagar.`;
        
//         userState[user].step = 'seleccionar_factura_pago';
//         userState[user].facturasPendientes = facturas; // Guardar TODAS las facturas
        
//         await client.sendMessage(user, mensajeFacturas);
        
//     } catch (error) {
//         console.error('Error al obtener datos de facturación:', error);
//         await client.sendMessage(user, '❌ Error temporal al consultar facturas. Intenta más tarde.');
        
//         // Volver al menú principal en caso de error
//         userState[user] = {};
//         showMainMenu(user);
//     }
// }

async function mostrarDatosFacturaReal(user) {
    try {
        const numeroDoc = userState[user].numeroDocumento;
        const facturas = await getInvoicesByClient(numeroDoc, 'open');
        
        if (!facturas || facturas.length === 0) {
            await client.sendMessage(user, '❌ No se encontraron facturas pendientes.');
            userState[user] = {};
            showMainMenu(user);
            return;
        }
        
        let mensajeFacturas = `📋 *FACTURAS PENDIENTES ENCONTRADAS* ✅\n\n`;
        mensajeFacturas += `👤 *Cliente:* ${userState[user].nombreCliente}\n`;
        mensajeFacturas += `📇 *Identificación:* ${numeroDoc}\n\n`;
        
        // Agregar cada factura al mensaje
        facturas.forEach((factura, index) => {
            mensajeFacturas += `*Factura ${index + 1}:*\n`;
            mensajeFacturas += `🔢 Número: ${factura.numberTemplate?.fullNumber || factura.number}\n`;
            mensajeFacturas += `💰 Valor: ${formatCurrencyCOP(factura.total)}\n`;
            mensajeFacturas += `📅 Vencimiento: ${new Date(factura.dueDate).toLocaleDateString('es-CO')}\n`;
            mensajeFacturas += `---\n`;
        });
        
        mensajeFacturas += `\n💳 *OPCIONES DE PAGO:*\n`;
        mensajeFacturas += `1. Generar link de pago PSE (Todas las facturas)\n`;
        mensajeFacturas += `2. Pago parcial (Cualquier monto)\n`;
        mensajeFacturas += `3. Volver al menú principal\n`;
        
        userState[user].step = 'seleccion_metodo_pago';
        userState[user].facturasPendientes = facturas;
        
        await client.sendMessage(user, mensajeFacturas);
        
    } catch (error) {
        console.error('Error al obtener datos de facturación:', error);
        await client.sendMessage(user, '❌ Error al consultar facturas. Intenta más tarde.');
        userState[user] = {};
        showMainMenu(user);
    }
}

async function handleNumeroDocumento(user, numeroDoc) {
    if (!numeroDoc || isNaN(numeroDoc)) {
        await client.sendMessage(user, '❌ Número de documento inválido. Ingresa solo números:');
        return;
    }
    
    userState[user].numeroDocumento = numeroDoc;
    
    try {
        // Buscar el contacto en Alegra
        const contacto = await getContactByIdentification(numeroDoc);
        
        if (contacto && contacto.id) {
            userState[user].idCliente = contacto.id;
            userState[user].nombreCliente = contacto.name;
            
            // Crear JSON con los datos
            const datosConsulta = {
                id: userState[user].id,
                tipoDocumento: userState[user].tipoDocumento,
                numeroDocumento: userState[user].numeroDocumento,
                idCliente: contacto.id,
                nombreCliente: contacto.name,
                timestamp: new Date().toISOString(),
                user: user
            };
            
            console.log('📦 Datos de consulta:', JSON.stringify(datosConsulta, null, 2));
            
            // ✅ LLAMAR DIRECTAMENTE A mostrarDatosFacturaReal
            await mostrarDatosFacturaReal(user);
            
        } else {
            await client.sendMessage(user, '❌ No se encontró el cliente en el sistema.');
            userState[user] = {};
            showMainMenu(user);
        }
        
    } catch (error) {
        console.error('Error al procesar cliente:', error);
        await client.sendMessage(user, '❌ Error al consultar los datos del cliente.');
        userState[user] = {};
        showMainMenu(user);
    }
}

// Primero, agreguemos debug logs para verificar el flujo
async function handleOpcionPagoPSE(user, opcion) {
    
    if (opcion === '1') {
        try {
            const facturas = userState[user].facturasPendientes;
            
            if (!facturas || facturas.length === 0) {
                console.log('❌ DEBUG: No hay facturas pendientes');
                await client.sendMessage(user, '❌ No hay facturas pendientes para generar pago.');
                userState[user] = {};
                showMainMenu(user);
                return;
            }
            
            const idCliente = userState[user].idCliente;
            console.log('🔍 DEBUG: ID Cliente:', idCliente);
            
            // VERIFICAR: ¿Está entrando aquí?
            console.log('🔍 DEBUG: Llamando a generatePaymentLink...');
            const linkPago = await generatePaymentLink(idCliente);
            console.log('🔍 DEBUG: Link generado:', linkPago);
            
            let mensajePago = `💳 *LINK DE PAGO GENERADO* 🔗\n\n`;
            mensajePago += `👤 Cliente: ${userState[user].nombreCliente}\n`;
            mensajePago += `📇 Documento: ${userState[user].numeroDocumento}\n\n`;
            
            mensajePago += `📋 *FACTURAS INCLUIDAS:*\n`;
            let total = 0;
            facturas.forEach((factura, index) => {
                mensajePago += `${index + 1}. ${factura.numberTemplate?.fullNumber || factura.number} - ${formatCurrencyCOP(factura.total)}\n`;
                total += factura.total;
            });
            
            mensajePago += `\n💰 *TOTAL A PAGAR:* ${formatCurrencyCOP(total)}\n\n`;
            mensajePago += `🔗 *LINK DE PAGO:*\n${linkPago}\n\n`;
            mensajePago += `⏰ *Link válido por 24 horas*\n`;
            mensajePago += `✅ Tu pago se actualizará automáticamente\n\n`;
            mensajePago += `_Haz clic en el link para realizar tu pago._`;
            
            console.log('🔍 DEBUG: Enviando mensaje con link de pago...');
            await client.sendMessage(user, mensajePago);
            userState[user] = {};
            showMainMenu(user);
            
        } catch (error) {
            console.error('❌ ERROR en handleOpcionPagoPSE:', error);
            await client.sendMessage(user, '❌ Error al generar el link de pago.');
            userState[user] = {};
            showMainMenu(user);
        }
        
    } else if (opcion === '2') {
        console.log('🔍 DEBUG: Opción 2 seleccionada - Pago parcial');
        const linkPagoParcial = "https://checkout.wompi.co/l/X9VH2G";
        
        let mensajeParcial = `💳 *LINK DE PAGO PARCIAL* 🔗\n\n`;
        mensajeParcial += `Puedes pagar cualquier monto parcial de tus facturas.\n\n`;
        
        const facturas = userState[user].facturasPendientes;
        if (facturas && facturas.length > 0) {
            mensajeParcial += `📋 *TUS FACTURAS PENDIENTES:*\n`;
            facturas.forEach((factura, index) => {
                mensajeParcial += `${index + 1}. ${factura.numberTemplate?.fullNumber || factura.number} - ${formatCurrencyCOP(factura.total)}\n`;
            });
            mensajeParcial += `\n`;
        }
        
        mensajeParcial += `🔗 *LINK DE PAGO PARCIAL:*\n${linkPagoParcial}\n\n`;
        mensajeParcial += `_Haz clic en el link para realizar tu pago parcial._`;
        
            await client.sendMessage(user, mensajeParcial);     
            // NO limpiar estado aquí para permitir más interacciones
            
        } else if (opcion === '3') {
        console.log('🔍 DEBUG: Opción 3 seleccionada - Volver al menú');
        userState[user] = {};
        showMainMenu(user);
    } else {
        console.log('🔍 DEBUG: Opción inválida:', opcion);
        await client.sendMessage(user, '❌ Opción inválida. Responde con 1, 2 o 3.');
    }
}

// Función para mostrar las zonas de pago
function showZonasPago(user, esRegistro = false) {
    const menu = `
Selecciona tu zona:

1 Ataco
2 Rioblanco
3 Planadas
4 Chaparral
5 Ortega
6 Coyaima
7 Espinal
8 Ibagué

Responde con el número de la opción que corresponde.`;
    
    userState[user].step = esRegistro ? 'registro_pago_zona' : 'cuentas_pago_zona';
    client.sendMessage(user, menu);
}

// Función para manejar la selección de cuentas de pago
async function handleCuentasPago(user, zona) {
    const cuenta = cuentasPago[zona];
    if (cuenta) {
        const mensaje = `
*${cuenta.nombre}*
Número de cuenta: ${cuenta.cuenta}
QR: ${cuenta.qr}

Por favor realiza el pago y luego selecciona la opción "Registrar pago" para notificarnos.`;
        client.sendMessage(user, mensaje);
    } else {
        client.sendMessage(user, 'Zona no válida. Por favor, intenta de nuevo.');
    }
    userState[user].step = 'main_menu';
}

async function handleRegistroPago(user) {
    try {
        const userData = userState[user].data;
        const zonaInfo = cuentasPago[userData.zona];
        
        if (!zonaInfo) {
            throw new Error('Información de zona no encontrada');
        }

        // Validar que exista el comprobante
        if (!userData.comprobante) {
            throw new Error('No se recibió el comprobante de pago');
        }

        // Crear ticket en Jira (usando la función original)
        const ticketPG = generateTicket('PG');
        const jiraDescription = `*Detalles del Pago:*
Nombre: ${userData.nombre}
Cédula: ${userData.cedula}
Zona: ${zonaInfo.nombre}
Cuenta: ${zonaInfo.cuenta}
Fecha: ${new Date().toLocaleString()}`;

        const jiraTicketKey = await createJiraTicket(
            `Registro de Pago - ${ticketPG}`,
            jiraDescription,
            'GRUP',
            'Task'
        );

        if (!jiraTicketKey) {
            throw new Error('Error al crear ticket en Jira');
        }

        // Adjuntar comprobante comprimido (nueva funcionalidad)
        const attachedFileName = await attachFileToJira(jiraTicketKey, userData.comprobante);
        
        if (!attachedFileName) {
            console.warn(`Ticket ${jiraTicketKey} creado pero no se pudo adjuntar el comprobante`);
        }

        // Mensaje de confirmación
        const confirmMessage = `
✅ *Comprobante Registrado Exitosamente*

*Detalles:*
- Ticket: ${ticketPG}
- Zona: ${zonaInfo.nombre}

Gracias por tu pago. El Pago se te acredita en tu cuenta en unos minutos*`;
        
        await client.sendMessage(user, confirmMessage);
        userState[user] = { step: 'main_menu', data: {} };

    } catch (error) {
        console.error('Error en handleRegistroPago:', error);
        
        await client.sendMessage(user, 
            `❌ *Error al registrar tu pago*\n\n${error.message}\n\nPor favor, intenta nuevamente.`);
        
        // Mantener los datos para reintento
        userState[user].step = 'registro_pago_comprobante';
    }
}

// Función para manejar la instalación de servicios nuevos
async function handleInstalacionServicios(user) {
    userState[user] = {
        step: 'instalacion_tipo_zona',
        data: {} // Almacenar los datos del usuario
    };
    const message = `
¿En qué zona se encuentra?

0 Menú principal
1 Zona urbana
2 Zona rural

Responde con el número de la opción que corresponde.`;
    client.sendMessage(user, message);
}

// Función para manejar servicios técnicos
async function handleServiciosTecnicos(user) {
    userState[user] = {
        step: 'servicios_tecnicos_tipo',
        data: {} // Almacenar los datos del usuario
    };
    const message = `
¿Qué servicio técnico necesitas?

0 Menú principal
1 Traslado de redes
2 Servicio técnico

Responde con el número de la opción que necesitas.`;
    client.sendMessage(user, message);
}


// // Evento para generar el código QR
// client.on('qr', (qr) => {
//     console.log('Escanea este código QR con tu teléfono:');
//     qrcode.generate(qr, { small: true });
// });

// Evento cuando el cliente está listo
// client.on('ready', () => {
//     console.log('¡Cliente listo!');
// });


// Evento para recibir mensajes
client.on('message', async (msg) => {
    const user = msg.from;
    const message = msg.body.trim();
    
    // =============================================
    // VERIFICACIÓN DE FALLA MASIVA - CÓDIGO CORREGIDO
    // =============================================
    // 1. Verificar si es un comando de administrador para falla masiva
    if (message.startsWith('/activarFalla') || message.startsWith('/desactivarFalla') || 
        message === '/estadoFalla' || message === '/statsFalla') {
        await procesarComandoFalla(user, message, client);
        return;
    }

    // 2. Verificar si el usuario es admin y está en flujo interactivo de falla masiva
    if (esAdmin(user) && estaEnFlujoAdmin(user)) {
        await procesarComandoFalla(user, message, client);
        return;
    }

    // 3. Verificar si hay falla masiva activa antes de procesar tickets
    const hayFallaMasiva = await manejarIntentoTicket(client, user);
    if (hayFallaMasiva) {
        return; // Detener el procesamiento si hay falla masiva
    }
    
    // =============================================
    // FIN DE VERIFICACIÓN DE FALLA MASIVA
    // =============================================

    // [EL RESTO DE TU CÓDIGO ACTUAL CONTINÚA AQUÍ...]
    // Inicializar estado si no existe
    if (!userState[user]) {
        userState[user] = { step: 'main_menu', data: {}, isProcessing: false };
        await showMainMenu(user);
        return;
    }

    // Ignorar si ya está procesando
    if (userState[user].isProcessing) return;
    userState[user].isProcessing = true;

    try {
        // Reiniciar el timer de inactividad
        resetInactivityTimer(user);

        // Comando "menu"
        if (message.toLowerCase() === 'menu' || message.toLowerCase() === 'menú' || message === '0') {
            userState[user].step = 'main_menu';
            userState[user].data = {};
            await showMainMenu(user);
            return;
        }

        // Rechazar audios
        if (msg.type === 'ptt' || (msg.hasMedia && msg.mimetype?.startsWith('audio/'))) {
            console.log('Audio recibido de:', msg.from);
            await msg.reply(
                '⚠️ *Aviso importante*\n\nNo atendemos mensajes de voz. ' +
                'Por favor, escribe tu consulta o usa el menú (escribe *menu*).'
            );
            return;
        }

        // Validar entrada inicial en main_menu
        if (userState[user].step === 'main_menu' && !['1', '2', '3', '4'].includes(message)) {
            await client.sendMessage(user, 'Opción no válida. Por favor, responde con el número de la opción que necesitas. Recuerda que en cualquier momento puedes enviar el número *0*, para que te redirija al menú principal.');
            await showMainMenu(user);
            return;
        }

        // Flujo de conversación
        switch (userState[user].step) {
            case 'main_menu':
                if (message === '1') {
                    await handleInstalacionServicios(user);
                } else if (message === '2') {
                    await handleServiciosTecnicos(user);
                } else if (message === '3') {
                    // Cambio de contraseña
                    userState[user] = {
                        step: 'cambio_contrasena_nombre',
                        data: {}
                    };
                    await client.sendMessage(user, 'Por favor, ingresa el nombre completo del titular:');
                } else if (message === '4') {
                    await showPagosMenu(user);
                }
                break;

            case 'pagos_menu':
                if (message === '1') {
                    // NUEVO: Consultar factura y pagar por PSE
                    iniciarConsultaFactura(user);
                } else if (message === '2') {
                    // Pago por corresponsal bancario (flujo actual de registrar pago)
                    showZonasPago(user, true);
                } else {
                    client.sendMessage(user, 'Opción no válida. Por favor responde con 1 o 2.');
                    showPagosMenu(user);
                }
                break;

            case 'solicitar_tipo_documento':
                handleTipoDocumento(user, message);
                break;
                
            case 'solicitar_numero_documento':
                handleNumeroDocumento(user, message);
                break;
            
            case 'seleccionar_factura_pago':
                await handleSeleccionFactura(user, message);
                break; 
                
            case 'seleccion_metodo_pago':
                handleOpcionPagoPSE(user, message);
                break;
                
            case 'pago_pse_en_proceso':
                // Manejar seguimiento o consultas del pago PSE
                if (message.toLowerCase() === 'menu') {
                    userState[user] = {};
                    showMainMenu(user);
                } else {
                    client.sendMessage(user, '¿Necesitas ayuda con tu pago PSE? Responde *MENU* para volver al inicio.');
                }
                break;

            case 'cuentas_pago_zona':
                if (['1', '2', '3', '4'].includes(message)) {
                    userState[user].data.zona = message;
                    await enviarCuentaConQR(user); // Envía cuenta + QR
                    userState[user].step = 'main_menu'; // Vuelve al menú
                } else {
                    await client.sendMessage(user, 'Opción inválida. Elige del 1 al 4.');
                }
                break;

            case 'registro_pago_zona':
                if (['1', '2', '3', '5', '6', '7', '8'].includes(message)) {
                    userState[user].data.zona = message;
                    userState[user].step = 'registro_pago_cedula';
                    client.sendMessage(user, 'Por favor, ingresa el número de cédula del titular:');
                } else {
                    client.sendMessage(user, 'Zona no válida. Por favor, selecciona una opción del 1 al 4.');
                    showZonasPago(user, true);
                }
                break;

            case 'registro_pago_cedula':
                if (message.length >= 6 && message.length <= 12 && /^\d+$/.test(message)) {
                    userState[user].data.cedula = message;
                    userState[user].step = 'registro_pago_nombre';
                    client.sendMessage(user, 'Por favor, ingresa el nombre completo del titular:');
                } else {
                    client.sendMessage(user, 'Cédula no válida. Debe contener entre 6 y 12 dígitos numéricos. Por favor, ingrésala nuevamente:');
                }
                break;

            case 'registro_pago_nombre':
                if (message.length >= 3 && message.split(' ').length >= 2) {
                    userState[user].data.nombre = message;
                    userState[user].step = 'registro_pago_comprobante';
                    client.sendMessage(user, 'Por favor, envía el comprobante de pago (captura de pantalla o foto del voucher):');
                } else {
                    client.sendMessage(user, 'Nombre no válido. Debe contener al menos nombre y apellido. Por favor, ingrésalo nuevamente:');
                }
                break;

            case 'registro_pago_comprobante':
                if (msg.hasMedia) {
                    try {
                        // Método directo sin safeEvaluate
                        const media = await msg.downloadMedia();
                        
                        if (!media) {
                            await client.sendMessage(user, '❌ No se pudo descargar el archivo. Intenta nuevamente.');
                            break;
                        }
                        
                        if (!media.mimetype.startsWith('image/')) {
                            await client.sendMessage(user, '❌ El archivo debe ser una imagen. Envíalo nuevamente.');
                            break;
                        }
                        
                        // Comprimir imagen si es muy grande
                        let processedData = media.data;
                        if (media.data.length > 5000000) { // > 5MB
                            console.log('Imagen muy grande, comprimiendo...');
                            // Aquí podrías implementar compresión si es necesario
                        }
                        
                        userState[user].data.comprobante = {
                            mimeType: media.mimetype,
                            data: processedData,
                            filename: `comprobante_${Date.now()}.${media.mimetype.split('/')[1]}`
                        };
                        
                        await handleRegistroPago(user);
                        
                    } catch (error) {
                        console.error('Error al descargar comprobante:', error);
                        
                        // Mensaje de error específico según el tipo
                        if (error.message.includes('serialize')) {
                            await client.sendMessage(user, 
                                '❌ Error técnico de WhatsApp. Por favor:\n' +
                                '1. Espera 30 segundos\n' +
                                '2. Intenta enviar el comprobante nuevamente\n' +
                                '3. Si persiste, envía la palabra "menu" para reiniciar');
                        } else {
                            await client.sendMessage(user, '❌ Error al procesar tu comprobante. Intenta nuevamente.');
                        }
                    }
                } else {
                    await client.sendMessage(user, 'Por favor, envía una imagen del comprobante de pago.');
                }
                break;

            case 'instalacion_tipo_zona':
                if (message === '1') {
                    userState[user].step = 'instalacion_urbana_nombre';
                    client.sendMessage(user, 'Por favor, ingresa el nombre completo del titular:');
                } else if (message === '2') {
                    userState[user].step = 'instalacion_rural_nombre';
                    client.sendMessage(user, 'Por favor, ingresa el nombre completo del titular:');
                } else {
                    client.sendMessage(user, 'Opción no válida. Por favor, responde con el número de la opción que corresponde.');
                }
                break;

            case 'instalacion_urbana_nombre':
                userState[user].data.nombre = message;
                userState[user].step = 'instalacion_urbana_cedula';
                client.sendMessage(user, 'Gracias. Ahora, ingresa tu número de cédula:');
                break;

            case 'instalacion_urbana_cedula': {
                // 1. Auto-limpieza: eliminar todo excepto dígitos
                const cedulaLimpia = message.replace(/\D/g, '');
                
                // 2. Validación (para Colombia: 6-10 dígitos)
                if (/^\d{6,10}$/.test(cedulaLimpia)) {
                    userState[user].data.cedula = cedulaLimpia;
                    userState[user].step = 'instalacion_urbana_contacto';
                    await client.sendMessage(user, 
                        '✅ Cédula registrada correctamente.\n\n' +
                        'Gracias. Ahora, ingresa tu número de contacto (solo números):');
                } else {
                    await client.sendMessage(user, 
                        '❌ Cédula inválida. Requisitos:\n' +
                        '• Solo dígitos numéricos \n' +
                        '• Sin puntos, espacios o guiones\n\n' +
                        'Por favor, ingresa tu cédula nuevamente:');
                }
                break;
            }

            case 'instalacion_urbana_contacto':
                // Eliminar cualquier carácter no numérico
                const soloNumeros = message.replace(/\D/g, '');
                
                if (soloNumeros.length >= 7 && soloNumeros.length <= 15) {
                    userState[user].data.contacto = soloNumeros;
                    userState[user].step = 'instalacion_urbana_direccion';
                    await client.sendMessage(user, 'Por último, ingresa tu dirección y la ciudad en dónde se va a adquirir el producto. También puedes colocar un punto de referencia:');
                } else {
                    await client.sendMessage(user, 'Número inválido. Ingresa solo números (ej: 3101234567):');
                }
                break;

            // case 'instalacion_urbana_direccion':
            //     userState[user].data.direccion = message;

            //     const ticketVentaUrbana = generateTicket('VU');
            //     const jiraTicketKeyUrbana = await createJiraTicket(
            //         `Venta Urbana - ${ticketVentaUrbana}`,
            //         `Nombre: ${userState[user].data.nombre}\nCédula: ${userState[user].data.cedula}\nContacto: ${userState[user].data.contacto}\nDirección: ${userState[user].data.direccion}`,
            //         'GRUPOIA',
            //         'Task'
            //     );

            //     if (jiraTicketKeyUrbana) {
            //         client.sendMessage(user, `Gracias por proporcionar los datos. En cuanto llegue tu turno, un agente se pondrá en contacto contigo.`);
            //     } else {
            //         client.sendMessage(user, 'Hubo un error al registrar tu solicitud en Jira. Por favor, intenta de nuevo más tarde.');
            //     }

            //     userState[user] = { step: 'main_menu', data: {} };
            //     break;

            case 'instalacion_urbana_direccion':
                userState[user].data.direccion = message;
                userState[user].step = 'instalacion_urbana_ubicacion';
                client.sendMessage(user, 'Por último, envía tu ubicación desde WhatsApp.');
                break;

            case 'instalacion_urbana_ubicacion':
                if (msg.type === 'location') {
                    const latitud = msg.location.latitude;
                    const longitud = msg.location.longitude;
                    const enlaceGoogleMaps = `https://www.google.com/maps?q=${latitud},${longitud}`;
                    userState[user].data.ubicacion = enlaceGoogleMaps;

                    const ticketVentaRural = generateTicket('VR');
                    const jiraTicketKeyRural = await createJiraTicket(
                        `Venta Urbana - ${ticketVentaRural}`,
                        `Nombre: ${userState[user].data.nombre}\nCédula: ${userState[user].data.cedula}\nContacto: ${userState[user].data.contacto}\nDirección: ${userState[user].data.direccion}\nUbicación: ${enlaceGoogleMaps}`,
                        'GRUP',
                        'Task'
                    );

                    if (jiraTicketKeyRural) {
                        client.sendMessage(user, `Gracias por proporcionar los datos. En unos minutos, un agente se pondrá en contacto contigo.`);
                    } else {
                        client.sendMessage(user, 'Hubo un error al registrar tu solicitud en Jira. Por favor, intenta de nuevo más tarde.');
                    }

                    userState[user] = { step: 'main_menu', data: {} };
                } else {
                    client.sendMessage(user, 'Por favor, envía tu ubicación desde WhatsApp.');
                }
                break;

            case 'instalacion_rural_nombre':
                userState[user].data.nombre = message;
                userState[user].step = 'instalacion_rural_cedula';
                client.sendMessage(user, 'Gracias. Ahora, ingresa tu número de cédula:');
                break;
            
            case 'instalacion_rural_cedula':
                // 1. Auto-limpieza: eliminar todo excepto dígitos
                const cedulaLimpia = message.replace(/\D/g, '');
                
                // 2. Validación (para Colombia: 6-10 dígitos)
                if (/^\d{6,10}$/.test(cedulaLimpia)) {
                    userState[user].data.cedula = cedulaLimpia;
                    userState[user].step = 'instalacion_rural_contacto'; // Ajusta al siguiente paso de tu flujo
                    await client.sendMessage(user, 
                        '✅ Cédula registrada correctamente.\n\n' +
                        'Gracias. Ahora, ingresa tu número de contacto:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Cédula inválida. Debe cumplir:\n' +
                        '• Solo números (sin letras o caracteres especiales)\n' +
                        '• Sin puntos, comas o espacios\n\n' +
                        'Por favor, ingresa tu número de cédula nuevamente:');
                }
                break;    
            
            case 'instalacion_rural_contacto':
                // Eliminar todo lo que no sean dígitos (auto-limpieza)
                const numeroLimpio = message.replace(/\D/g, '');
                
                // Validar longitud del número (7-15 dígitos)
                if (numeroLimpio.length >= 7 && numeroLimpio.length <= 15) {
                    userState[user].data.contacto = numeroLimpio;
                    userState[user].step = 'instalacion_rural_direccion';
                    await client.sendMessage(user, 
                        '✅ Número registrado correctamente.\n\n' + 
                        'Por favor, cuéntanos en qué vereda o municipio te encuentras:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Formato de número incorrecto. Debe cumplir:\n' +
                        '• Sin espacios, guiones u otros símbolos\n\n' +
                        'Ejemplo válido: 3101234567\n\n' +
                        'Por favor, ingresa tu número de contacto nuevamente:');
                }
                break;

            case 'instalacion_rural_direccion':
                userState[user].data.direccion = message;
                userState[user].step = 'instalacion_rural_ubicacion';
                client.sendMessage(user, 'Por último, envía tu ubicación desde WhatsApp.');
                break;

            case 'instalacion_rural_ubicacion':
                if (msg.type === 'location') {
                    const latitud = msg.location.latitude;
                    const longitud = msg.location.longitude;
                    const enlaceGoogleMaps = `https://www.google.com/maps?q=${latitud},${longitud}`;
                    userState[user].data.ubicacion = enlaceGoogleMaps;

                    const ticketVentaRural = generateTicket('VR');
                    const jiraTicketKeyRural = await createJiraTicket(
                        `Venta Rural - ${ticketVentaRural}`,
                        `Nombre: ${userState[user].data.nombre}\nCédula: ${userState[user].data.cedula}\nContacto: ${userState[user].data.contacto}\nDirección: ${userState[user].data.direccion}\nUbicación: ${enlaceGoogleMaps}`,
                        'GRUP',
                        'Task'
                    );

                    if (jiraTicketKeyRural) {
                        client.sendMessage(user, `Gracias por proporcionar los datos. En unos minutos, un agente se pondrá en contacto contigo.`);
                    } else {
                        client.sendMessage(user, 'Hubo un error al registrar tu solicitud en Jira. Por favor, intenta de nuevo más tarde.');
                    }

                    userState[user] = { step: 'main_menu', data: {} };
                } else {
                    client.sendMessage(user, 'Por favor, envía tu ubicación desde WhatsApp.');
                }
                break;

            case 'servicios_tecnicos_tipo':
                // QUITAR la verificación de falla masiva aquí para permitir seleccionar zona
                if (message === '1') {
                    userState[user].step = 'traslado_redes_nombre';
                    client.sendMessage(user, 'Por favor, ingresa el nombre completo del titular:');
                } else if (message === '2') {
                    userState[user].step = 'soporte_tecnico_nombre';
                    client.sendMessage(user, 'Por favor, ingresa el nombre completo del titular:');
                } else {
                    client.sendMessage(user, 'Opción no válida. Por favor, responde con el número de la opción que necesitas.');
                }
                break;

            case 'traslado_redes_nombre':
                userState[user].data.nombre = message;
                userState[user].step = 'traslado_redes_contacto';
                client.sendMessage(user, 'Gracias. Ahora, ingresa tu número de contacto:');
                break;

            case 'traslado_redes_contacto': {
                // 1. Limpiar el mensaje (eliminar todo excepto dígitos)
                const contactoLimpiado = message.replace(/\D/g, '');
                
                // 2. Validación (ejemplo: mínimo 7 dígitos para un número colombiano)
                if (/^\d{7,15}$/.test(contactoLimpiado)) {
                    userState[user].data.contacto = contactoLimpiado;
                    userState[user].step = 'traslado_redes_cedula'; // CORREGIDO: Ahora pide cédula
                    await client.sendMessage(user, 
                        '✅ Número de contacto registrado correctamente.\n\n' +
                        'Ahora, ingresa el número de cédula del titular:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Número de contacto inválido. Requisitos:\n' +
                        '• Solo dígitos numéricos\n' +
                        '• Sin espacios, guiones o caracteres especiales\n\n' +
                        'Ejemplo válido: 3101234567\n\n' +
                        'Por favor, ingresa tu número de contacto nuevamente:');
                }
                break;
            }

            case 'traslado_redes_cedula': { // CORREGIDO: Ahora viene después del contacto
                // 1. Limpieza y validación de cédula
                const cedulaLimpia = message.replace(/\D/g, '');
                
                if (/^\d{6,10}$/.test(cedulaLimpia)) {
                    userState[user].data.cedula = cedulaLimpia;
                    userState[user].step = 'traslado_redes_direccion'; // CORREGIDO: Ahora pide dirección
                    await client.sendMessage(user, 
                        '✅ Cédula registrada correctamente.\n\n' +
                        'Por último, indica la dirección a donde se realizará el traslado:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Cédula inválida. Requisitos:\n' +
                        '• Solo números (6-10 dígitos)\n' +
                        '• Sin puntos, espacios o guiones\n\n' +
                        'Ejemplo: 1234567890\n\n' +
                        'Por favor, ingresa la cédula nuevamente:');
                }
                break;
            }

            case 'traslado_redes_direccion': // CORREGIDO: Ahora es el último paso
                userState[user].data.direccion = message;
                
                // 2. Generación de ticket (solo si todos los datos están completos)
                const ticketTR = generateTicket('TR');
                const jiraTicketKeyTR = await createJiraTicket(
                    `Traslado de Redes - ${ticketTR}`,
                    `Nombre: ${userState[user].data.nombre}\nContacto: ${userState[user].data.contacto}\nCédula: ${userState[user].data.cedula}\nDirección: ${userState[user].data.direccion}`,
                    'GRUP',
                    'Task'
                );

                // 3. Respuesta al usuario
                if (jiraTicketKeyTR) {
                    await client.sendMessage(user, 
                        `✅ Solicitud registrada\n\n` +
                        `Gracias por proporcionar los datos. Hemos registrado tu solicitud de traslado de redes con:\n` +
                        `📋 Ticket: ${ticketTR}\n` +
                        `👤 Nombre: ${userState[user].data.nombre}\n` +
                        `📞 Contacto: ${userState[user].data.contacto}\n` +
                        `🆔 Cédula: ${userState[user].data.cedula}\n` +
                        `📍 Dirección: ${userState[user].data.direccion}\n\n` +
                        `Pronto nos contactaremos contigo.`);
                } else {
                    await client.sendMessage(user, '❌ Error al registrar tu solicitud. Por favor, intenta nuevamente más tarde.');
                }
                
                // 4. Reset del estado
                userState[user] = { step: 'main_menu', data: {} };
                break;

            case 'soporte_tecnico_nombre':
                userState[user].data.nombre = message;
                userState[user].step = 'soporte_tecnico_contacto';
                client.sendMessage(user, 'Gracias. Ahora, ingresa tu número de contacto:');
                break;

            case 'soporte_tecnico_contacto': {
                // 1. Limpieza: eliminar todo excepto dígitos
                const contactoLimpiado = message.replace(/\D/g, '');
                
                // 2. Validación (para números colombianos: 10 dígitos para móviles)
                if (/^\d{10}$/.test(contactoLimpiado)) {
                    userState[user].data.contacto = contactoLimpiado;
                    userState[user].step = 'soporte_tecnico_cedula';
                    await client.sendMessage(user, 
                        '✅ Número de contacto registrado correctamente.\n\n' +
                        'Por favor, ingresa el número de cédula del titular del servicio:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Número inválido. Requisitos:\n' +
                        '• Sin indicativo, espacios o caracteres especiales\n\n' +
                        'Ejemplo válido: 3101234567\n\n' +
                        'Por favor, ingresa tu número de contacto nuevamente:');
                }
                break;
            }

            case 'soporte_tecnico_cedula': {
                // 1. Auto-limpieza: eliminar todo excepto dígitos
                const cedulaLimpia = message.replace(/\D/g, '');
                
                // 2. Validación (para Colombia: 6-10 dígitos)
                if (/^\d{6,10}$/.test(cedulaLimpia)) {
                    userState[user].data.cedula = cedulaLimpia;
                    userState[user].step = 'soporte_tecnico_zona';
                    await client.sendMessage(user, 
                        '✅ Cédula registrada correctamente.\n\n' +
                        'Ahora, selecciona tu zona:\n\n' +
                        '1 Ataco\n' +
                        '2 Rioblanco\n' +
                        '3 Planadas\n' +
                        '4 Chaparral\n' +
                        '5 Ortega\n' +
                        '6 Coyaima\n' +
                        '7 Espinal\n' +
                        '8 Ibagué\n\n' +
                        'Responde con el número de tu zona:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Cédula inválida. Requisitos:\n' +
                        '• Solo dígitos numéricos (0-9)\n' +
                        '• Sin puntos, espacios o guiones\n\n' +
                        'Por favor, ingresa tu cédula nuevamente:');
                }
                break;
            }

            case 'soporte_tecnico_zona': {
                // Permitir seleccionar zona normalmente
                const opcionesZona = {
                    '1': 'Ataco',
                    '2': 'Rioblanco',
                    '3': 'Planadas',
                    '4': 'Chaparral',
                    '5': 'Ortega',
                    '6': 'Coyaima',
                    '7': 'Espinal',
                    '8': 'Ibagué'
                };
                
                if (opcionesZona[message]) {
                    userState[user].data.zona = opcionesZona[message];
                    userState[user].step = 'soporte_tecnico_tipo_zona';
                    await client.sendMessage(user, 
                        `✅ Zona ${opcionesZona[message]} seleccionada.\n\n` +
                        '¿Es zona urbana o rural?\n\n' +
                        '1: Urbana\n' +
                        '2: Rural');
                } else {
                    await client.sendMessage(user, 
                        '❌ Opción inválida. Por favor, selecciona una zona del 1 al 8:');
                }
                break;
            }

            case 'soporte_tecnico_tipo_zona': {
                const tipoZona = {
                    '1': 'Urbana',
                    '2': 'Rural'
                };
                
                if (tipoZona[message]) {
                    const zonaBase = userState[user].data.zona; // Ej: "Ataco"
                    const tipoZonaSeleccionada = tipoZona[message]; // "Urbana" o "Rural"
                    const zonaCompleta = `${zonaBase} Zona ${tipoZonaSeleccionada}`;
                    
                    // OBTENER ESTADO ACTUAL DE FALLA MASIVA
                    const fallaMasiva = getEstadoFalla(); // ← Esto debe devolver {activa: boolean, zona: string}
                    
                    console.log('🔍 DEBUG Falla Masiva:', {
                        fallaActiva: fallaMasiva.activa,
                        zonaFalla: fallaMasiva.zona,
                        zonaUsuario: zonaCompleta,
                        coincide: fallaMasiva.activa && fallaMasiva.zona === zonaCompleta
                    });
                    
                    // VERIFICAR SI HAY FALLA MASIVA EN ESTA ZONA
                    if (fallaMasiva.activa && fallaMasiva.zona === zonaCompleta) {
                        // Zona con falla masiva - bloquear creación de ticket
                        await client.sendMessage(user, 
                            "⚠️ *FALLA MASIVA REPORTADA*\n\n" +
                            `Actualmente tenemos una falla reportada en *${zonaCompleta}*.\n\n` +
                            "No podemos procesar tickets de SOPORTE TÉCNICO para esta zona en este momento.\n\n" +
                            "📋 *Opciones disponibles:*\n" +
                            "• Intentar nuevamente más tarde\n" +
                            "• Contactar soporte telefónico\n" +
                            "• Usar otras opciones del menú principal\n\n" +
                            "Lamentamos los inconvenientes."
                        );
                        
                        // Resetear estado y volver al menú
                        userState[user] = { step: 'main_menu', data: {} };
                        await showMainMenu(user);
                    } else {
                        // Zona sin falla masiva - continuar normalmente
                        userState[user].data.zona = zonaCompleta;
                        userState[user].step = 'soporte_tecnico_problema';
                        await client.sendMessage(user, 
                            `✅ ${zonaCompleta} registrada correctamente.\n\n` +
                            'Por último, describe el problema:');
                    }
                } else {
                    await client.sendMessage(user, 
                        '❌ Opción inválida. Por favor, selecciona:\n\n1: Urbana\n2: Rural');
                }
                break;
            }

            case 'soporte_tecnico_problema':
                userState[user].data.problema = message;

                const ticketST = generateTicket('ST');
                try {
                    await createJiraTicket(
                        `Soporte Técnico - ${ticketST}`,
                        `Nombre: ${userState[user].data.nombre}\nContacto: ${userState[user].data.contacto}\nCédula: ${userState[user].data.cedula}\nZona: ${userState[user].data.zona}\nProblema: ${userState[user].data.problema}`,
                        'GRUP',
                        'Task'
                    );
                    await client.sendMessage(user,
                        '✅ *Ticket creado*\n\n' +
                        `Número de seguimiento: *${ticketST}*\n` +
                        `Zona: ${userState[user].data.zona}\n` +
                        'Estaremos resolviendo tu caso pronto. Un técnico se comunicará contigo de ser necesario, para brindar soporte de primer nivel.\n\n*Por favor debe estar ubicado frente al dispositivo para hacer efectivo el soporte técnico*'
                    );
                } catch (error) {
                    console.error('Error Jira:', error);
                    await client.sendMessage(user,
                        '❌ *Error al procesar tu ticket*\n' +
                        'Por favor intenta nuevamente más tarde.'
                    );
                }

                userState[user] = { step: 'main_menu', data: {} };
                break;
 
            case 'cambio_contrasena_nombre':
                // Validación mejorada pero manteniendo el mensaje original
                if (/^[A-Za-zÁÉÍÓÚáéíóúÑñ\s]{5,}$/.test(message) && message.split(' ').length >= 2) {
                    userState[user].data.nombre = message.trim();
                    userState[user].step = 'cambio_contrasena_cedula';
                    await client.sendMessage(user, 'Gracias. Ahora, ingresa el número de cédula del titular:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Nombre inválido. Debe contener nombre y apellido (solo letras).\n' +
                        'Por favor, ingresa el nombre nuevamente:');
                }
                break;

            case 'cambio_contrasena_cedula': {
                const cedulaLimpia = message.replace(/\D/g, '');
                
                // Validación mejorada manteniendo mensajes originales
                if (/^\d{6,10}$/.test(cedulaLimpia) && !/^(\d)\1+$/.test(cedulaLimpia)) {
                    userState[user].data.cedula = cedulaLimpia;
                    userState[user].step = 'cambio_contrasena_contacto';
                    await client.sendMessage(user, 
                        '✅ Cédula registrada correctamente.\n\n' +
                        'Gracias. Ahora, ingresa el número de contacto del titular:');
                } else {
                    await client.sendMessage(user, 
                        '❌ Cédula inválida. Requisitos:\n' +
                        '• Debe contener solo números\n' +
                        '• Sin puntos, espacios o caracteres especiales\n\n' +
                        'Por favor, ingresa tu cédula nuevamente:');
                }
                break;
            }

            case 'cambio_contrasena_contacto': {
                const contactoLimpiado = message.replace(/\D/g, '');
                
                // Validación mejorada para número colombiano manteniendo mensaje original
                if (contactoLimpiado.length === 10 && /^3[0-9]{9}$/.test(contactoLimpiado)) {
                    userState[user].data.contacto = contactoLimpiado;
                    userState[user].step = 'cambio_contrasena_password';
                    await client.sendMessage(user, '✅ Listo. Ahora ingresa tu nueva contraseña. Recuerda:\n' +
                        '• 8 a 16 caracteres\n' +
                        '• Que contenga mínimo una mayúsculas, una minúsculas y números\n' +
                        '• Sin espacios ni caracteres especiales');
                } else {
                    await client.sendMessage(user, '❌ Número muy corto. Ingresa un número válido de al menos 10 dígitos:');
                }
                break;
            }

            case 'cambio_contrasena_password': {
                const password = message.trim();
                const isValid = password.length >= 8 && 
                                password.length <= 16 &&
                                /[A-Z]/.test(password) &&
                                /[a-z]/.test(password) &&
                                /[0-9]/.test(password) &&
                                !/\s/.test(password) &&
                                !/[!@#$%^&*(),.?":{}|<>]/.test(password);
                
                if (isValid) {
                    userState[user].data.password = password;
                    const ticketCC = generateTicket('CC');
                    
                    try {
                        const jiraTicketKeyCC = await createJiraTicket(
                            `Cambio de Contraseña - ${ticketCC}`,
                            `Nombre: ${userState[user].data.nombre}\nCédula: ${userState[user].data.cedula}\nNúmero de contacto: ${userState[user].data.contacto}\nNueva Contraseña: ${userState[user].data.password}`,
                            'GRUP',
                            'Task'
                        );
                        
                        if (jiraTicketKeyCC) {
                            await client.sendMessage(user, `Gracias por proporcionar los datos. Hemos registrado tu solicitud de cambio de contraseña con el ticket ${ticketCC}.`);
                        } else {
                            throw new Error('Error al crear ticket en Jira');
                        }
                    } catch (error) {
                        console.error('Error Jira:', error);
                        await client.sendMessage(user, 'Hubo un error al registrar tu solicitud en Jira. Por favor, intenta de nuevo más tarde.');
                    }
                    
                    userState[user] = { step: 'main_menu', data: {} };
                } else {
                    await client.sendMessage(user, 
                        '❌ Contraseña inválida. Recuerda:\n' +
                        '• 8-16 caracteres\n' +
                        '• Mayúsculas, minúsculas y números\n' +
                        '• Sin espacios ni caracteres especiales\n\n' +
                        'Por favor, ingresa la contraseña nuevamente:');
                }
                break;
            }

            case 'inactivo':
                // No hacer nada si el usuario está marcado como inactivo
                break;

            default:
                userState[user] = { step: 'main_menu', data: {} };
                showMainMenu(user);
                break;
        }
    } catch (error) {
        console.error('Error al procesar el mensaje:', {
            status: error.response ? error.response.status : 'No response',
            data: error.response ? error.response.data : error.message,
        });
        await client.sendMessage(user, '❌ Ocurrió un error al procesar tu solicitud. Por favor, intenta nuevamente.');
        userState[user].step = 'main_menu';
        userState[user].data = {};
    } finally {
        userState[user].isProcessing = false;
    }
});

client.on('call', async (call) => {
    console.log('Llamada recibida de:', call.from);
    
    try {
        // Enviar mensaje automático
        await client.sendMessage(call.from, 
            '⚠️ *Aviso importante*\n\nLo sentimos, no atendemos llamadas por este medio. ' +
            'Por favor, utiliza el menú de opciones para recibir asistencia.\n\nEscribe *menu* para ver las opciones disponibles.');
        
        // Rechazar la llamada automáticamente
        await call.reject();
    } catch (error) {
        console.error('Error al manejar llamada:', error);
    }
});

process.on('SIGINT', async () => {
    console.log('\nCerrando bot de forma segura...');
    
    // Limpiar timers
    Object.values(inactivityTimers).forEach(timer => clearTimeout(timer));
    
    try {
        await client.destroy();
        console.log('Bot cerrado correctamente');
        process.exit(0);
    } catch (error) {
        console.error('Error al cerrar:', error);
        process.exit(1);
    }
});

// Inicializar el cliente
client.initialize();