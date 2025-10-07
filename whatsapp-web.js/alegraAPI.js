// alegraAPI.js (archivo modificado)
const axios = require('axios');
require('dotenv').config();

// Configuración de la API desde variables de entorno
const ALEGRA_BASE_URL = process.env.ALEGRA_BASE_URL || 'https://api.alegra.com/api/v1';
const ALEGRA_USERNAME = process.env.ALEGRA_USERNAME;
const ALEGRA_PASSWORD = process.env.ALEGRA_PASSWORD;

// Verificar que las credenciales estén configuradas
if (!ALEGRA_USERNAME || !ALEGRA_PASSWORD) {
  throw new Error('❌ Credenciales de Alegra no configuradas. Verifica tu archivo .env');
}

// Cliente para hacer requests a la API de Alegra
const alegraClient = axios.create({
  baseURL: ALEGRA_BASE_URL,
  auth: {
    username: ALEGRA_USERNAME,
    password: ALEGRA_PASSWORD
  },
  headers: {
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  }
});

/**
 * Busca un contacto por número de identificación
 * @param {string} identification - Número de documento/identificación
 * @returns {Promise<Object>} - Datos del contacto incluyendo ID
 */
async function getContactByIdentification(identification) {
  try {
    const response = await alegraClient.get('/contacts', {
      params: {
        identification: identification
      }
    });
    
    if (response.data && response.data.length > 0) {
      return response.data[0]; // Retorna el primer contacto encontrado
    }
    
    return null; // No se encontró el contacto
  } catch (error) {
    console.error('Error buscando contacto en Alegra:', error.response?.data || error.message);
    throw new Error('No se pudo buscar el cliente en el sistema');
  }
}

/**
 * Obtiene el enlace al portal del cliente para un contacto específico
 * @param {number} contactId - ID del contacto en Alegra
 * @returns {Promise<string>} - URL del portal del cliente
 */
async function getClientPortalLink(contactId) {
  try {
    const response = await alegraClient.get(`/contacts/${contactId}`, {
      params: {
        fields: 'statementLink'
      }
    });
    
    return response.data.statementLink || null;
  } catch (error) {
    console.error('Error obteniendo enlace del portal:', error.response?.data || error.message);
    throw new Error('No se pudo generar el enlace al portal del cliente');
  }
}

/**
 * Busca facturas por identificación del cliente
 * @param {string} clientIdentification - Identificación del cliente
 * @param {string} status - Estado de la factura (open, closed, etc.)
 * @returns {Promise<Array>} - Array de facturas
 */
async function getInvoicesByClient(clientIdentification, status = 'open') {
  try {
    const response = await alegraClient.get('/invoices', {
      params: {
        status,
        client_identification: clientIdentification
      }
    });
    
    return response.data;
  } catch (error) {
    console.error('Error fetching invoices from Alegra:', error.response?.data || error.message);
    throw new Error('No se pudieron obtener las facturas del sistema');
  }
}

/**
 * Obtiene los detalles de una factura específica
 * @param {number} invoiceId - ID de la factura en Alegra
 * @returns {Promise<Object>} - Detalles de la factura
 */
async function getInvoiceDetails(invoiceId) {
  try {
    const response = await alegraClient.get(`/invoices/${invoiceId}`);
    return response.data;
  } catch (error) {
    console.error('Error fetching invoice details from Alegra:', error.response?.data || error.message);
    throw new Error('No se pudieron obtener los detalles de la factura');
  }
}

/**
 * Genera el link de pago del portal de clientes para un contacto específico
 * @param {number} contactId - ID del contacto en Alegra
 * @returns {Promise<string>} - URL del portal de clientes (statementLink)
 */
async function generatePaymentLink(contactId) {
  try {
    const response = await alegraClient.get(`/contacts/${contactId}`, {
      params: {
        fields: 'statementLink'
      }
    });
    
    if (response.data && response.data.statementLink) {
      return response.data.statementLink;
    } else {
      throw new Error('No se pudo generar el link de pago');
    }
  } catch (error) {
    console.error('Error generando link de pago:', error.response?.data || error.message);
    throw new Error('No se pudo generar el link de pago del portal de clientes');
  }
}

// No olvides agregarlo al module.exports
module.exports = {
  getContactByIdentification,
  getClientPortalLink: generatePaymentLink, // Puedes reemplazar la anterior o mantener ambas
  getInvoicesByClient,
  getInvoiceDetails,
  generatePaymentLink
};